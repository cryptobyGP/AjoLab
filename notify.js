// Email receipts and notices. Needs RESEND_API_KEY (resend.com). Without it, receipts and
// notifications still show inside the app; only the email is skipped.
const KEY = process.env.RESEND_API_KEY || '';
const BREVO = process.env.BREVO_API_KEY || '';                       // Brevo (free, can email anyone). Needs BREVO_SENDER = an email verified in Brevo.
const BREVO_SENDER = process.env.BREVO_SENDER || '';
const BREVO_NAME = process.env.BREVO_SENDER_NAME || 'AjoLabs';
const GAS_URL = process.env.GAS_URL || '', GAS_SECRET = process.env.GAS_SECRET || '';   // Google Apps Script relay: sends from your Gmail to anyone
const ON = !!(GAS_URL && GAS_SECRET) || !!(BREVO && BREVO_SENDER) || !!KEY;
const FROM = process.env.EMAIL_FROM || 'AjoLabs <onboarding@resend.dev>';
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
// Resend's free plan allows about 2 emails per second. Send one at a time and retry if it says "too many requests".
let chain = Promise.resolve();
// Providers to try, in order. If one fails (for example the Apps Script relay is misconfigured), the next one still sends the email.
function providers(payload) {
  const list = [];
  if (GAS_URL && GAS_SECRET) list.push(['Apps Script', () => fetch(GAS_URL, { method: 'POST', redirect: 'follow', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ secret: GAS_SECRET, to: [].concat(payload.to)[0], subject: payload.subject, html: payload.html, text: payload.text, name: 'AjoLabs' }) }), body => /"ok"\s*:\s*true/.test(body)]);
  if (BREVO && BREVO_SENDER) list.push(['Brevo', () => fetch('https://api.brevo.com/v3/smtp/email', { method: 'POST', headers: { 'api-key': BREVO, 'Content-Type': 'application/json', accept: 'application/json' }, body: JSON.stringify({ sender: { name: BREVO_NAME, email: BREVO_SENDER }, to: [].concat(payload.to).map(email => ({ email })), subject: payload.subject, htmlContent: payload.html, textContent: payload.text }) }), () => true]);
  if (KEY) list.push(['Resend', () => fetch('https://api.resend.com/emails', { method: 'POST', headers: { Authorization: 'Bearer ' + KEY, 'Content-Type': 'application/json' }, body: JSON.stringify(payload) }), () => true]);
  return list;
}
function sendMail(payload, label) {
  chain = chain.then(async () => {
    for (const [name, call, okBody] of providers(payload)) {
      for (let i = 0; i < 3; i++) {
        try {
          const r = await call(), body = await r.text();
          if (r.ok && okBody(body)) { await new Promise(z => setTimeout(z, 600)); return true; }
          if (r.status === 429 && i < 2) { await new Promise(z => setTimeout(z, 1200 * (i + 1))); continue; }
          console.error(label + ' failed (' + name + ')', r.status, body.slice(0, 160)); break;
        } catch (e) { console.error(label + ' failed (' + name + ')', e.message); break; }
      }
    }
    return false;
  }).catch(() => false);
  return chain;
}
const ngn = n => '₦' + Number(n).toLocaleString('en-NG');

// Same seed, same bars as the in-app receipt (decoration only, not a scannable code).
function bars(seed) {
  let h = 2166136261; for (const c of String(seed)) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619) >>> 0; }
  const rnd = () => { h ^= h << 13; h >>>= 0; h ^= h >>> 17; h ^= h << 5; h >>>= 0; return h; };
  const out = []; let x = 0, dark = true;
  while (x < 96) { const w = 1 + rnd() % 3; out.push([dark, w]); x += w; dark = !dark; }
  let d = ''; for (let k = 0; k < 12; k++) d += rnd() % 10;
  return { cells: out, digits: d[0] + ' ' + d.slice(1, 7) + ' ' + d.slice(7) };
}
// Receipt as a paper ticket. Tables and plain colours only, so it holds up in Gmail and other mail apps.
function dirOf(rc, ok) {
  if (!ok) return '';
  if (/^(fund|payout|hb|dep|claim)$/.test(rc.kind || '') || /^(Funded from wallet|Holdback released|Deposit returned|Fees claimed|Tip received)$/.test(rc.title)) return 'in';
  if (rc.kind === 'withdraw' || /^(Sent to wallet|Tip sent|Deposit received|Payment received|Auto-paid)$/.test(rc.title)) return 'out';
  return '';
}
function ticket(user, rc, ok, head, intro) {
  const dir = dirOf(rc, ok), amtCol = dir === 'in' ? '#0a7a3d' : dir === 'out' ? '#c0392b' : '#0b1a12', sign = dir === 'in' ? '+' : dir === 'out' ? '-' : '';
  const BG = '#eef3f0', b = bars(rc.id), when = new Date(rc.at).toUTCString().replace(' GMT', ' UTC');
  const extra = [rc.fee && ['Service fee', ngn(rc.fee)], rc.sig && ['Solana record', String(rc.sig).slice(0, 6) + '...' + String(rc.sig).slice(-6)], ['Status', rc.status || 'Successful']].filter(Boolean);
  const lab = t => `<div style="font-size:11px;letter-spacing:1.5px;text-transform:uppercase;color:#7b8a82">${t}</div>`;
  const notch = `<table width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;background:#ffffff"><tr><td width="14" height="28" style="background:${BG};border-radius:0 14px 14px 0;font-size:0;line-height:0">&nbsp;</td><td style="border-bottom:2px dashed #cdd7d2;font-size:0;line-height:0" height="14">&nbsp;</td><td width="14" height="28" style="background:${BG};border-radius:14px 0 0 14px;font-size:0;line-height:0">&nbsp;</td></tr></table>`;
  const barRow = `<table cellpadding="0" cellspacing="0" align="center" style="border-collapse:collapse;margin:0 auto"><tr>${b.cells.map(([d, w]) => `<td width="${w * 2}" height="54" bgcolor="${d ? '#0b1a12' : '#ffffff'}" style="font-size:0;line-height:0">&nbsp;</td>`).join('')}</tr></table>`;
  const scallop = `<table width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse"><tr>${Array.from({ length: 12 }, () => `<td align="center" height="10" style="background:#ffffff;font-size:0;line-height:0"><div style="width:14px;height:7px;background:${BG};border-radius:0 0 0 0;margin:0 auto;border-radius:14px 14px 0 0;font-size:0">&nbsp;</div></td>`).join('')}</tr></table>`;
  return `<div style="background:${BG};padding:28px 12px;font-family:Arial,Helvetica,sans-serif"><div style="max-width:420px;margin:auto;color:#0b1a12">
    <div style="background:#ffffff;border-radius:24px 24px 0 0;padding:26px 26px 14px;text-align:center">
      <img src="${SITE}/logo-email.png" width="44" height="44" alt="AjoLabs" style="vertical-align:middle;border-radius:12px"><span style="font-size:20px;font-weight:bold;vertical-align:middle;margin-left:8px">AjoLabs</span>
      <div style="margin:18px auto 0;width:56px;height:56px;border-radius:28px;background:${ok ? '#3fd68b' : '#f6c453'};color:#0b1a12;font-size:30px;line-height:56px;font-weight:bold">${ok ? '&#10003;' : '!'}</div>
      <div style="font-size:21px;font-weight:bold;margin:14px 0 6px">${head}</div>
      <div style="font-size:14px;line-height:1.5;color:#6b7a72;margin:0 6px 6px">${intro}${esc(rc.summary)}</div></div>
    ${notch}
    <div style="background:#ffffff;padding:6px 26px 18px">
      <table width="100%" cellpadding="0" cellspacing="0"><tr><td valign="top">${lab('Receipt ID')}<div style="font-size:15px;font-weight:bold;margin-top:3px;word-break:break-all">${esc(rc.id)}</div></td>${rc.amount != null ? `<td valign="top" align="right">${lab('Amount')}<div style="font-size:19px;font-weight:bold;margin-top:3px;color:${amtCol}">${sign}${esc(ngn(rc.amount))}</div></td>` : ''}</tr></table>
      <div style="margin-top:16px">${lab('Date &amp; time')}<div style="font-size:15px;font-weight:bold;margin-top:3px">${esc(when)}</div></div>
      <div style="background:#f2f6f4;border-radius:14px;padding:12px 14px;margin-top:16px"><div style="font-size:15px;font-weight:bold">${esc(rc.circleName || 'AjoLabs balance')}</div><div style="font-size:12px;color:#6b7a72;margin-top:2px;word-break:break-all">Ref ${esc(rc.reference || rc.id)}</div></div>
      <table width="100%" cellpadding="0" cellspacing="0" style="margin-top:8px">${extra.map(([k, v]) => `<tr><td style="padding:8px 0 0;font-size:14px;color:#7b8a82">${esc(k)}</td><td align="right" style="padding:8px 0 0;font-size:14px;font-weight:bold;word-break:break-all">${esc(v)}</td></tr>`).join('')}</table>
      <div style="margin-top:22px">${barRow}</div>
      <div style="text-align:center;font-size:11px;letter-spacing:4px;margin-top:6px">${b.digits}</div>
      <p style="text-align:center;margin:20px 0 4px"><a href="${esc(SITE)}" style="display:inline-block;background:#3fd68b;color:#0b1a12;padding:12px 26px;border-radius:99px;text-decoration:none;font-weight:bold">Open AjoLabs</a></p>
      <p style="text-align:center;color:#8a9890;font-size:11.5px;margin:12px 0 0">Test money. AjoLabs runs on Paga's sandbox, not a real bank transfer.</p></div>
    ${scallop}</div></div>`;
}

async function email(user, rc) {
  if (!ON || !user.email || user.email.startsWith('demo:')) return;
  const ok = /^(successful|success|received)$/i.test(rc.status || 'Successful');
  const rows = [['Receipt', rc.id], ['Date', new Date(rc.at).toUTCString()], rc.circleName && ['Circle', rc.circleName],
    rc.amount != null && ['Amount', ngn(rc.amount)], ['Reference', rc.reference || rc.id], ['Status', rc.status]].filter(Boolean);
  // Deposits and withdrawals get the friendly layout: "You got paid! 💸 ₦5,000 just landed", "Deposit Successful  Hi Ada! Great news! ..."
  const kindOf = rc.kind === 'fund' || rc.kind === 'payout' ? 'in' : rc.kind === 'withdraw' ? 'out' : '';
  if (kindOf) {
    const first = esc((user.name || '').trim().split(/\s+/)[0] || 'there'), amt = rc.amount != null ? ngn(rc.amount) : '';
    const toWallet = /wallet/i.test(rc.title);
    const head = kindOf === 'in' ? (ok ? (rc.kind === 'payout' ? 'Payout Successful' : 'Deposit Successful') : 'Deposit ' + esc(rc.status)) : (ok ? 'Withdrawal Successful' : 'Withdrawal ' + esc(rc.status));
    const subject = kindOf === 'in' ? `You got paid! 💸 ${amt} just landed` : ok ? `Money sent! ${toWallet ? '🚀' : '🏦'} ${amt} is on its way` : `Withdrawal failed ⚠️ ${amt} is back in your balance`;
    const intro = `Hi ${first}! ${ok ? 'Great news! ' : ''}`;
    const rows2 = rows.filter(([k]) => k !== 'Status');
    const html2 = ticket(user, rc, ok, head, intro);
    const text2 = `${head}\n${intro}${rc.summary}\n\n` + rows2.map(([k, v]) => `${k}: ${v}`).join('\n');
    return sendMail({ from: FROM, to: [user.email], subject, html: html2, text: text2 }, 'email');
  }
  const html = ticket(user, rc, ok, esc(rc.title), '');
  const text = `${rc.title}\n${rc.summary}\n\n` + rows.map(([k, v]) => `${k}: ${v}`).join('\n');
  await sendMail({ from: FROM, to: [user.email], subject: `${ok ? '' : '[' + rc.status + '] '}${rc.title}${rc.amount != null ? ' · ' + ngn(rc.amount) : ''}`, html, text }, 'email');
}

async function reminder(user, r) {
  if (!ON || !user.email || user.email.startsWith('demo:')) return;
  const html = `<div style="font-family:Arial,sans-serif;max-width:480px;margin:auto;color:#111"><h2 style="margin:0 0 6px">${esc(r.title)}</h2><p style="color:#555;margin:0 0 18px">${esc(r.summary)}</p>
    <p><a href="${esc(r.url)}" style="display:inline-block;background:#3fd68b;color:#0b1a12;padding:12px 22px;border-radius:99px;text-decoration:none;font-weight:bold">Open AjoLabs</a></p>
    <p style="color:#888;font-size:12px;margin-top:22px">AjoLabs runs on Paga’s sandbox with test money.</p></div>`;
  await sendMail({ from: FROM, to: [user.email], subject: r.title, html, text: `${r.title}\n${r.summary}\n${r.url}` }, 'reminder email');
}

async function otp(user, code, purpose) {
  if (!ON || !user.email || user.email.startsWith('demo:')) return false;
  const what = purpose === 'mandate' ? 'connect your bank' : purpose === 'export' ? 'export your wallet key' : 'send money to your bank';
  const html = `<div style="font-family:Arial,sans-serif;max-width:480px;margin:auto;color:#111"><h2 style="margin:0 0 6px">Your AjoLabs code</h2><p style="color:#555">Use this code to ${what}. It expires in 10 minutes. If this was not you, ignore this email. If it landed in Spam, tap “Not spam” so future codes reach your inbox.</p><p style="font-size:34px;letter-spacing:8px;font-weight:bold;margin:18px 0">${esc(code)}</p><p style="color:#888;font-size:12px">AjoLabs runs on Paga’s sandbox with test money.</p></div>`;
  return sendMail({ from: FROM, to: [user.email], subject: `${code} is your AjoLabs code`, html, text: `Your AjoLabs code: ${code} (expires in 10 minutes)` }, 'otp email');
}

// Welcome email: sent once, right after a new user's own account number is created.
// The logo is a hosted PNG (email apps block inline images and SVG).
const SITE = (process.env.PUBLIC_URL || 'https://ajolab.onrender.com').replace(/\/$/, '');
async function welcome(user, acc) {
  if (!ON || !user.email || user.email.startsWith('demo:') || !acc) return false;
  const first = esc((user.name || '').trim().split(/\s+/)[0] || 'there');
  const aid = String(user.uid || '').replace(/^did:privy:/, '');
  const row = (k, v, big) => `<tr><td style="padding:12px 0;color:#7a8a82;font-size:13px;border-top:1px solid #e6eeea">${k}</td><td style="padding:12px 0;text-align:right;border-top:1px solid #e6eeea;${big ? 'font-size:22px;letter-spacing:1px;font-weight:bold;color:#0b1a12' : 'font-size:13px;color:#0b1a12;word-break:break-all'}">${v}</td></tr>`;
  const html = `<div style="background:#f3f8f5;padding:24px 12px;font-family:Arial,Helvetica,sans-serif"><div style="max-width:480px;margin:auto;background:#ffffff;border-radius:20px;overflow:hidden;color:#111">
    <div style="background:#0b0f0d;padding:28px 24px;text-align:center"><img src="${SITE}/logo-email.png" width="64" height="64" alt="AjoLabs" style="display:block;margin:0 auto 12px;border-radius:18px"><div style="color:#ffffff;font-size:20px;font-weight:bold">AjoLabs</div><div style="color:#3fd68b;font-size:13px;margin-top:4px">Save together. Get paid safely.</div></div>
    <div style="padding:26px 24px"><h2 style="margin:0 0 8px;font-size:22px">Welcome, ${first}</h2>
    <p style="color:#555;line-height:1.5;margin:0 0 18px">Your AjoLabs account is ready. Send naira to the account number below from any bank app and it lands in your AjoLabs balance.</p>
    <table style="width:100%;border-collapse:collapse;margin-bottom:6px">${row('Account number', esc(acc.number), true)}${row('Bank', esc(acc.bank || 'Paga'))}${row('Account name', esc(acc.name || user.name || ''))}${row('Account ID', esc(aid))}</table>
    <p style="margin:22px 0 6px"><a href="${esc(SITE)}" style="display:inline-block;background:#3fd68b;color:#0b1a12;padding:13px 24px;border-radius:99px;text-decoration:none;font-weight:bold">Open AjoLabs</a></p>
    <p style="color:#888;font-size:12px;line-height:1.5;margin:18px 0 0">Keep your Account ID handy if you ever need help from us. AjoLabs runs on Paga’s sandbox with test money.</p></div></div></div>`;
  const text = `Welcome to AjoLabs, ${(user.name || '').trim().split(/\s+/)[0] || 'there'}\n\nAccount number: ${acc.number}\nBank: ${acc.bank || 'Paga'}\nAccount name: ${acc.name || user.name || ''}\nAccount ID: ${aid}\n\nOpen AjoLabs: ${SITE}`;
  return sendMail({ from: FROM, to: [user.email], subject: 'Welcome to AjoLabs · your account number', html, text }, 'welcome email');
}

// Chat alerts. Plain emails with no secrets: the owner is told a user wrote, the user is told the team replied.
// An announcement from the owner (for example Merry Christmas). Plain paragraphs, greets the user by first name.
async function announce(user, subject, body) {
  if (!ON || !user.email || user.email.startsWith('demo:')) return false;
  const first = (user.name || '').trim().split(/\s+/)[0] || 'there';
  const paras = String(body || '').split(/\n{2,}/).map(x => x.trim()).filter(Boolean);
  const html = `<div style="background:#f3f8f5;padding:24px 12px;font-family:Arial,Helvetica,sans-serif"><div style="max-width:480px;margin:auto;background:#ffffff;border-radius:20px;overflow:hidden;color:#111">
    <div style="background:#0b0f0d;padding:26px 24px;text-align:center"><img src="${SITE}/logo-email.png" width="56" height="56" alt="AjoLabs" style="display:block;margin:0 auto 10px;border-radius:16px"><div style="color:#ffffff;font-size:20px">AjoLabs</div></div>
    <div style="padding:26px 24px"><p style="margin:0 0 14px;font-size:18px">Hi ${esc(first)},</p>${paras.map(x => `<p style="color:#333;line-height:1.6;margin:0 0 14px">${esc(x).replace(/\n/g, '<br>')}</p>`).join('')}
    <p style="margin:22px 0 6px"><a href="${esc(SITE)}" style="display:inline-block;background:#3fd68b;color:#0b1a12;padding:13px 24px;border-radius:99px;text-decoration:none;font-weight:bold">Open AjoLabs</a></p>
    <p style="color:#888;font-size:12px;line-height:1.5;margin:18px 0 0">AjoLabs runs with test money. You are getting this because you have an AjoLabs account.</p></div></div></div>`;
  const text = `Hi ${first},\n\n${paras.join('\n\n')}\n\nOpen AjoLabs: ${SITE}\n\nAjoLabs runs with test money. You are getting this because you have an AjoLabs account.`;
  return sendMail({ from: FROM, to: [user.email], subject: String(subject).slice(0, 120), html, text }, 'announcement');
}
async function chatAlert(to, user, text, flagged) {
  if (!ON) return;
  const who = esc(user.name || user.email || 'A user');
  const html = `<div style="font-family:Arial,sans-serif;max-width:480px;margin:auto;color:#111"><h2 style="margin:0 0 6px">${flagged ? 'Needs you: ' : ''}New AjoLabs chat</h2><p style="color:#555;margin:0 0 12px"><b>${who}</b> wrote:</p><blockquote style="margin:0 0 18px;padding:10px 14px;background:#f2f6f4;border-radius:10px">${esc(String(text).slice(0, 300))}</blockquote><p><a href="${esc(SITE)}" style="display:inline-block;background:#3fd68b;color:#0b1a12;padding:12px 22px;border-radius:99px;text-decoration:none;font-weight:bold">Open dashboard</a></p></div>`;
  await sendMail({ from: FROM, to: [to], subject: (flagged ? 'Needs you: ' : '') + 'New chat from ' + (user.name || 'a user'), html, text: `${user.name || 'A user'}: ${String(text).slice(0, 300)}` }, 'chat alert');
}
async function chatReply(user, text) {
  if (!ON || !user.email || user.email.startsWith('demo:')) return;
  const html = `<div style="font-family:Arial,sans-serif;max-width:480px;margin:auto;color:#111"><h2 style="margin:0 0 6px">The AjoLabs team replied</h2><blockquote style="margin:12px 0 18px;padding:10px 14px;background:#f2f6f4;border-radius:10px">${esc(String(text).slice(0, 400))}</blockquote><p><a href="${esc(SITE)}" style="display:inline-block;background:#3fd68b;color:#0b1a12;padding:12px 22px;border-radius:99px;text-decoration:none;font-weight:bold">Open your chat</a></p></div>`;
  await sendMail({ from: FROM, to: [user.email], subject: 'The AjoLabs team replied', html, text: `The AjoLabs team replied: ${String(text).slice(0, 400)}` }, 'chat reply');
}

module.exports = { announce, email, otp, reminder, welcome, chatAlert, chatReply, enabled: ON };
