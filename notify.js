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
    const html2 = `<div style="background:#f3f8f5;padding:24px 12px;font-family:Arial,Helvetica,sans-serif"><div style="max-width:480px;margin:auto;background:#ffffff;border-radius:20px;overflow:hidden;color:#111">
      <div style="background:#0b0f0d;padding:22px 24px;text-align:center"><img src="${SITE}/logo-email.png" width="48" height="48" alt="AjoLabs" style="display:block;margin:0 auto 8px;border-radius:14px"><div style="color:#fff;font-size:17px;font-weight:bold">AjoLabs</div></div>
      <div style="padding:24px"><div style="display:inline-block;padding:5px 12px;border-radius:99px;font-size:12px;font-weight:bold;margin-bottom:12px;background:${ok ? '#e3f8ec' : '#fde8e8'};color:${ok ? '#0a7a3d' : '#b42318'}">${head}</div>
      <p style="color:#222;font-size:16px;line-height:1.55;margin:0 0 18px">${intro}${esc(rc.summary)}</p>
      <table style="width:100%;border-collapse:collapse">${rows2.map(([k, v]) => `<tr><td style="padding:10px 0;color:#7a8a82;font-size:13px;border-top:1px solid #e6eeea">${esc(k)}</td><td style="padding:10px 0;text-align:right;border-top:1px solid #e6eeea;font-size:14px;color:#0b1a12;word-break:break-all">${esc(v)}</td></tr>`).join('')}</table>
      <p style="margin:22px 0 4px"><a href="${esc(SITE)}" style="display:inline-block;background:#3fd68b;color:#0b1a12;padding:12px 22px;border-radius:99px;text-decoration:none;font-weight:bold">Open AjoLabs</a></p>
      <p style="color:#888;font-size:12px;margin:16px 0 0">AjoLabs runs on Paga’s sandbox with test money.</p></div></div></div>`;
    const text2 = `${head}\n${intro}${rc.summary}\n\n` + rows2.map(([k, v]) => `${k}: ${v}`).join('\n');
    return sendMail({ from: FROM, to: [user.email], subject, html: html2, text: text2 }, 'email');
  }
  const html = `<div style="font-family:Arial,sans-serif;max-width:480px;margin:auto;color:#111">
    <div style="display:inline-block;padding:4px 10px;border-radius:99px;font-size:12px;font-weight:bold;margin-bottom:10px;background:${ok ? '#e3f8ec' : '#fde8e8'};color:${ok ? '#0a7a3d' : '#b42318'}">${ok ? 'Successful' : esc(rc.status)}</div><h2 style="margin:0 0 6px">${esc(rc.title)}</h2><p style="color:#555;margin:0 0 18px">${esc(rc.summary)}</p>
    <table style="width:100%;border-collapse:collapse">${rows.map(([k, v]) => `<tr><td style="padding:8px 0;color:#666;border-top:1px solid #eee">${esc(k)}</td><td style="padding:8px 0;text-align:right;border-top:1px solid #eee">${esc(v)}</td></tr>`).join('')}</table>
    <p style="color:#888;font-size:12px;margin-top:22px">AjoLabs runs on Paga’s sandbox with test money.</p></div>`;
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
  const what = purpose === 'mandate' ? 'connect your bank' : 'send money to your bank';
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

module.exports = { email, otp, reminder, welcome, enabled: ON };
