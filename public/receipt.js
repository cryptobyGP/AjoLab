/* Receipts as an image or a PDF. Drawn in the browser on a canvas, so nothing is sent anywhere and no library is needed. */
const RC_LOGO='<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128" viewBox="0 0 64 64"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#4DE19B"/><stop offset="1" stop-color="#27BA77"/></linearGradient></defs><rect width="64" height="64" rx="18" fill="url(#g)"/><circle cx="32" cy="32" r="17" fill="none" stroke="#0B0F0D" stroke-opacity=".35" stroke-width="1.5"/><circle cx="32" cy="15" r="6" fill="#0B0F0D"/><circle cx="46.7" cy="23.5" r="4.2" fill="#0B0F0D"/><circle cx="46.7" cy="40.5" r="4.2" fill="#0B0F0D"/><circle cx="32" cy="49" r="4.2" fill="#0B0F0D"/><circle cx="17.3" cy="40.5" r="4.2" fill="#0B0F0D"/><circle cx="17.3" cy="23.5" r="4.2" fill="#0B0F0D"/></svg>';

// Break text into lines that fit a width. Very long words (like references) are split by letter.
function rcWrap(ctx,text,maxW){
  const out=[]; let line="";
  for(const w of String(text).split(" ")){
    let word=w;
    while(ctx.measureText(word).width>maxW){
      let i=word.length; while(i>1&&ctx.measureText(word.slice(0,i)).width>maxW) i--;
      if(line){ out.push(line); line=""; }
      out.push(word.slice(0,i)); word=word.slice(i);
    }
    const t=line?line+" "+word:word;
    if(ctx.measureText(t).width>maxW&&line){ out.push(line); line=word; } else line=t;
  }
  if(line) out.push(line);
  return out;
}

// Which way did the money go? in = added to the balance (green), out = taken out or paid (red).
function rcDir(r){
  if(!rcOk(r)) return "";
  if(/^(fund|payout|hb|dep|claim|rebate)$/.test(r.kind||"")||/^(Funded from wallet|Holdback released|Deposit returned|Fees claimed|Tip received|Money received|Fee rebate)$/.test(r.title)) return "in";
  if(r.kind==="withdraw"||/^(Sent to wallet|Tip sent|Money sent|Deposit received|Payment received|Auto-paid)$/.test(r.title)) return "out";
  return "";
}
const rcSign=r=>({in:"+",out:"-"}[rcDir(r)]||"");
const rcCol=r=>({in:"#0a7a3d",out:"#c0392b"}[rcDir(r)]||"#0b1a12");
// A steady barcode look made from the receipt id (same id, same bars). It is decoration, not a scannable code.
function rcBars(seed){
  let h=2166136261; for(const c of String(seed)){ h^=c.charCodeAt(0); h=Math.imul(h,16777619)>>>0; }
  const rnd=()=>{ h^=h<<13; h>>>=0; h^=h>>>17; h^=h<<5; h>>>=0; return h; };
  const bars=[]; let x=0, dark=true;
  while(x<96){ const w=1+rnd()%3; if(dark) bars.push([x,w]); x+=w; dark=!dark; }
  let d=""; for(let k=0;k<12;k++) d+=rnd()%10;
  return {bars,total:x,digits:d.slice(0,1)+" "+d.slice(1,7)+" "+d.slice(7)};
}
const RC_CHECK='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="64" height="64" aria-hidden="true"><circle cx="32" cy="32" r="30" fill="#3fd68b"/><path d="M19 33l9 9 17-19" fill="none" stroke="#0b1a12" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const RC_WARN='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="64" height="64" aria-hidden="true"><circle cx="32" cy="32" r="30" fill="#f6c453"/><path d="M32 18v18M32 44v2" fill="none" stroke="#0b1a12" stroke-width="6" stroke-linecap="round"/></svg>';
const rcOk=r=>/^(successful|success|received)$/i.test(r.status||"Successful");

// The receipt as a paper ticket, shown in the app.
function rcTicket(r){
  const e=s=>String(s==null?"":s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const ok=rcOk(r), b=rcBars(r.id);
  const more=[r.fee&&["Service fee",money(r.fee)],r.sig&&["Solana record",r.sig.slice(0,6)+"..."+r.sig.slice(-6)],["Status",r.status||"Successful"]].filter(Boolean);
  return '<div class="rtk">'+
   '<div class="rtk-top"><div class="rtk-brand"><svg width="30" height="30" viewBox="0 0 64 64" aria-hidden="true"><rect width="64" height="64" rx="18" fill="#3fd68b"/><circle cx="32" cy="32" r="17" fill="none" stroke="#0b0f0d" stroke-opacity=".35" stroke-width="1.5"/><circle cx="32" cy="15" r="6" fill="#0b0f0d"/><circle cx="46.7" cy="23.5" r="4.2" fill="#0b0f0d"/><circle cx="46.7" cy="40.5" r="4.2" fill="#0b0f0d"/><circle cx="32" cy="49" r="4.2" fill="#0b0f0d"/><circle cx="17.3" cy="40.5" r="4.2" fill="#0b0f0d"/><circle cx="17.3" cy="23.5" r="4.2" fill="#0b0f0d"/></svg><span>AjoLabs</span></div>'+
   (ok?RC_CHECK:RC_WARN)+'<h2>'+e(r.title)+'</h2><p>'+e(r.summary)+'</p></div>'+
   '<div class="rtk-bot"><div class="rtk-two"><div><small>Receipt ID</small><b>'+e(r.id)+'</b></div>'+(r.amount!=null?'<div class="r"><small>Amount</small><b style="color:'+rcCol(r)+'">'+rcSign(r)+e(money(r.amount))+'</b></div>':'')+'</div>'+
   '<div class="rtk-one"><small>Date &amp; time</small><b>'+e(new Date(r.at).toLocaleString("en-NG",{dateStyle:"medium",timeStyle:"short"}).replace(","," •"))+'</b></div>'+
   '<div class="rtk-chip"><svg width="34" height="34" viewBox="0 0 64 64" aria-hidden="true"><rect width="64" height="64" rx="18" fill="#3fd68b"/><circle cx="32" cy="32" r="17" fill="none" stroke="#0b0f0d" stroke-opacity=".35" stroke-width="1.5"/><circle cx="32" cy="15" r="6" fill="#0b0f0d"/><circle cx="46.7" cy="23.5" r="4.2" fill="#0b0f0d"/><circle cx="46.7" cy="40.5" r="4.2" fill="#0b0f0d"/><circle cx="32" cy="49" r="4.2" fill="#0b0f0d"/><circle cx="17.3" cy="40.5" r="4.2" fill="#0b0f0d"/><circle cx="17.3" cy="23.5" r="4.2" fill="#0b0f0d"/></svg><div><b>'+e(r.circleName||"AjoLabs balance")+'</b><small>Ref '+e(r.reference||r.id)+'</small></div></div>'+
   more.map(x=>'<div class="rtk-line"><span>'+e(x[0])+'</span><b>'+e(x[1])+'</b></div>').join("")+
   '<svg class="rtk-bars" viewBox="0 0 '+b.total+' 40" preserveAspectRatio="none" aria-hidden="true">'+b.bars.map(x=>'<rect x="'+x[0]+'" y="0" width="'+x[1]+'" height="40" fill="#0b1a12"/>').join("")+'</svg><div class="rtk-num">'+b.digits+'</div>'+
   '<p class="rtk-note">Test money. Paga sandbox, not a real bank transfer.</p></div><div class="rtk-edge"></div></div>';
}

async function receiptCanvas(r){
  try{ await document.fonts.ready; }catch(e){}
  const FONT='"Poppins","Helvetica Neue",Arial,sans-serif', W=1080, X0=60, TW=W-120, P=64, IW=TW-2*P, CX=W/2;
  const ok=rcOk(r), b=rcBars(r.id);
  const more=[r.fee&&["Service fee",money(r.fee)],r.sig&&["Solana record",r.sig.slice(0,6)+"..."+r.sig.slice(-6)],["Status",r.status||"Successful"]].filter(Boolean);
  const when=new Date(r.at).toLocaleString("en-NG",{dateStyle:"medium",timeStyle:"short"}).replace(","," •");
  const cv=document.createElement("canvas"), ctx=cv.getContext("2d");
  ctx.font="400 32px "+FONT; const sum=rcWrap(ctx,r.summary||"",IW-40);
  ctx.font="600 38px "+FONT; const ids=rcWrap(ctx,r.id,r.amount!=null?IW-330:IW);
  ctx.font="400 26px "+FONT; const note=rcWrap(ctx,"Test money. AjoLabs runs on Paga's sandbox, so this is a record of a test transaction, not proof of a real bank transfer.",IW);
  const top=60, hTop=64+72+36+120+30+70+sum.length*44+54;       // logo, badge, title, summary
  const hBot=40+34+ids.length*50+30+ 34+50+36+ 130+30+ more.length*62+30+ 150+46+36+ note.length*36+30+36+60;
  const H=top+hTop+hBot+60;
  cv.width=W; cv.height=H;
  ctx.fillStyle="#eef3f0"; ctx.fillRect(0,0,W,H);
  // shadow + ticket body
  ctx.save(); ctx.shadowColor="rgba(11,26,18,.10)"; ctx.shadowBlur=40; ctx.shadowOffsetY=14; ctx.fillStyle="#fff"; ctx.beginPath(); ctx.roundRect(X0,top,TW,H-top-60,44); ctx.fill(); ctx.restore();
  const cut=top+hTop, bottom=H-60;
  ctx.fillStyle="#eef3f0"; for(const x of [X0,X0+TW]){ ctx.beginPath(); ctx.arc(x,cut,28,0,7); ctx.fill(); }
  for(let x=X0+60;x<X0+TW-30;x+=(TW-120)/5){ ctx.beginPath(); ctx.arc(x,bottom,26,0,7); ctx.fill(); }
  ctx.strokeStyle="#c8d3cd"; ctx.lineWidth=3; ctx.setLineDash([12,12]); ctx.beginPath(); ctx.moveTo(X0+60,cut); ctx.lineTo(X0+TW-60,cut); ctx.stroke(); ctx.setLineDash([]);
  const svgImg=svg=>new Promise(res=>{ const i=new Image(); i.onload=()=>res(i); i.onerror=()=>res(null); i.src="data:image/svg+xml;charset=utf-8,"+encodeURIComponent(svg); });
  const logo=await svgImg(RC_LOGO), badge=await svgImg(ok?RC_CHECK.replace('width="64" height="64"','width="240" height="240"'):RC_WARN.replace('width="64" height="64"','width="240" height="240"'));
  let y=top+64; ctx.textAlign="left"; ctx.font="600 40px "+FONT; const bw=ctx.measureText("AjoLabs").width, bx=CX-(72+16+bw)/2;
  if(logo) ctx.drawImage(logo,bx,y-4,72,72); ctx.fillStyle="#0b1a12"; ctx.fillText("AjoLabs",bx+88,y+50);
  y+=72+36; if(badge) ctx.drawImage(badge,CX-60,y,120,120);
  y+=120+30+50; ctx.textAlign="center"; ctx.fillStyle="#0b1a12"; ctx.font="700 54px "+FONT; ctx.fillText(r.title,CX,y);
  y+=20+34; ctx.fillStyle="#6b7a72"; ctx.font="400 32px "+FONT; sum.forEach(l=>{ ctx.fillText(l,CX,y); y+=44; });
  // lower half
  y=cut+40+34; ctx.textAlign="left";
  const lab=(t,x,yy,al)=>{ ctx.textAlign=al||"left"; ctx.fillStyle="#7b8a82"; ctx.font="500 24px "+FONT; ctx.fillText(t.toUpperCase().split("").join(String.fromCharCode(8202)),x,yy); };
  lab("Receipt ID",X0+P,y); if(r.amount!=null) lab("Amount",X0+TW-P,y,"right");
  y+=48; ctx.fillStyle="#0b1a12"; ctx.font="600 38px "+FONT; ctx.textAlign="left"; ids.forEach((l,k)=>ctx.fillText(l,X0+P,y+k*50));
  if(r.amount!=null){ ctx.textAlign="right"; ctx.font="700 44px "+FONT; ctx.fillStyle=rcCol(r); ctx.fillText(rcSign(r)+money(r.amount),X0+TW-P,y); ctx.fillStyle="#0b1a12"; }
  y+=(ids.length-1)*50+30+34; lab("Date & time",X0+P,y);
  y+=50; ctx.textAlign="left"; ctx.fillStyle="#0b1a12"; ctx.font="500 36px "+FONT; ctx.fillText(when,X0+P,y);
  y+=36; ctx.fillStyle="#f2f6f4"; ctx.beginPath(); ctx.roundRect(X0+P,y,IW,130,28); ctx.fill();
  if(logo) ctx.drawImage(logo,X0+P+28,y+27,76,76);
  ctx.fillStyle="#0b1a12"; ctx.font="600 34px "+FONT; ctx.fillText(r.circleName||"AjoLabs balance",X0+P+128,y+57);
  ctx.fillStyle="#6b7a72"; ctx.font="400 26px "+FONT; let ref="Ref "+(r.reference||r.id); while(ctx.measureText(ref).width>IW-160&&ref.length>8) ref=ref.slice(0,-2); ctx.fillText(ref,X0+P+128,y+100);
  y+=130+30;
  more.forEach(x=>{ ctx.textAlign="left"; ctx.fillStyle="#7b8a82"; ctx.font="400 30px "+FONT; ctx.fillText(x[0],X0+P,y+30); ctx.textAlign="right"; ctx.fillStyle="#0b1a12"; ctx.font="500 32px "+FONT; ctx.fillText(x[1],X0+TW-P,y+30); y+=62; });
  y+=30; const bwid=IW-120, sc=bwid/b.total; ctx.fillStyle="#0b1a12"; b.bars.forEach(q=>ctx.fillRect(X0+P+60+q[0]*sc,y,Math.max(2,q[1]*sc-1),150));
  y+=150+46; ctx.textAlign="center"; ctx.fillStyle="#0b1a12"; ctx.font="400 26px "+FONT; ctx.fillText(b.digits.split("").join(String.fromCharCode(8202)),CX,y);
  y+=36+10; ctx.fillStyle="#7b8a82"; ctx.font="400 26px "+FONT; note.forEach(l=>{ ctx.fillText(l,CX,y); y+=36; });
  y+=18; ctx.fillStyle="#1f9d63"; ctx.font="600 28px "+FONT; ctx.fillText("ajolab.onrender.com",CX,y);
  ctx.textAlign="left";
  return cv;
}

const rcBlob=(cv,type,q)=>new Promise(res=>cv.toBlob(res,type,q));

// A one-page PDF that holds the receipt image (JPEG).
function pdfFromJpeg(jpg,w,h){
  const te=new TextEncoder(), chunks=[], offs=[]; let len=0;
  const put=x=>{ const b=typeof x==="string"?te.encode(x):x; chunks.push(b); len+=b.length; };
  const PW=420, PH=Math.round(PW*h/w*100)/100;
  put("%PDF-1.4\n");
  const o=(n,fn)=>{ offs[n]=len; put(n+" 0 obj\n"); fn(); put("endobj\n"); };
  o(1,()=>put("<< /Type /Catalog /Pages 2 0 R >>\n"));
  o(2,()=>put("<< /Type /Pages /Kids [3 0 R] /Count 1 >>\n"));
  o(3,()=>put("<< /Type /Page /Parent 2 0 R /MediaBox [0 0 "+PW+" "+PH+"] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>\n"));
  o(4,()=>{ put("<< /Type /XObject /Subtype /Image /Width "+w+" /Height "+h+" /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length "+jpg.length+" >>\nstream\n"); put(jpg); put("\nendstream\n"); });
  const cs="q "+PW+" 0 0 "+PH+" 0 0 cm /Im0 Do Q";
  o(5,()=>put("<< /Length "+cs.length+" >>\nstream\n"+cs+"\nendstream\n"));
  const xr=len; put("xref\n0 6\n0000000000 65535 f \n");
  for(let n=1;n<=5;n++) put(String(offs[n]).padStart(10,"0")+" 00000 n \n");
  put("trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n"+xr+"\n%%EOF");
  return new Blob(chunks,{type:"application/pdf"});
}

function saveBlob(blob,name){ const a=document.createElement("a"); a.href=URL.createObjectURL(blob); a.download=name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(()=>URL.revokeObjectURL(a.href),4000); }
const rcName=r=>"AjoLabs-receipt-"+String(r.id).replace(/[^\w-]/g,"");

// kind: "image", "pdf" or "share" (opens the phone's share sheet, or saves the image if sharing is not possible)
async function rcSave(r,kind){
  try{
    const cv=await receiptCanvas(r);
    if(kind==="pdf"){ const jb=await rcBlob(cv,"image/jpeg",0.92); const jpg=new Uint8Array(await jb.arrayBuffer()); saveBlob(pdfFromJpeg(jpg,cv.width,cv.height),rcName(r)+".pdf"); toast("PDF saved"); return; }
    const png=await rcBlob(cv,"image/png");
    if(kind==="share"){
      const f=new File([png],rcName(r)+".png",{type:"image/png"});
      if(navigator.canShare&&navigator.canShare({files:[f]})){ try{ await navigator.share({files:[f],title:r.title,text:r.summary}); return; }catch(e){ if(e&&e.name==="AbortError") return; } }
    }
    saveBlob(png,rcName(r)+".png"); toast(kind==="share"?"Saved. Share it from your gallery.":"Image saved");
  }catch(e){ toast("Could not make the receipt: "+e.message); }
}
const rcCanShare=()=>{ try{ return !!(navigator.canShare&&navigator.canShare({files:[new File(["x"],"a.png",{type:"image/png"})]})); }catch(e){ return false; } };
