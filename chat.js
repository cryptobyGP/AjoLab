// Support chat: users write to the owner. A bot answers at once and keeps them on hold until the owner takes over.
// Messages live in a separate store value per user (small, capped). Only a short summary per chat goes in the main db.
const { db, save, id, putBlob, getBlob } = require('./store');
const notify = require('./notify');
const MAX_TEXT = 600, MAX_MSGS = 150, MAX_CHATS = 400, PER_MIN = 6;

const meta = () => (db.meta = db.meta || {}, db.meta.chats = db.meta.chats || {});
const bare = s => String(s).replace(/^did:privy:/, '');
const key = uid => 'chat:' + bare(uid).replace(/[^\w-]/g, '_');
const clean = t => String(t == null ? '' : t).replace(/\r/g, '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').trim();

// Fixed answers. No AI: a bot guessing about someone's money could be wrong. Anything it does not know goes to the owner.
const QUICK = ['When do I get my payout?', 'My payment is stuck or pending', 'Do I need KYC / ID check?', 'Talk to a human'];
const ANSWERS = [
  { re: /^talk to a human$|\b(human|agent|real person|speak to|talk to)\b/i, flag: true,
    text: 'Okay, I have flagged this for the AjoLabs team. Please write what happened below, and he will reply here as soon as he is online.' },
  { re: /^when do i get my payout\?$|\b(payout|pay out|my turn|when will i (get|receive)|receive my money)\b/i,
    text: 'A round pays out once everyone in it has paid. The pot, minus the small fee, lands in your AjoLabs balance. From Portfolio you can send it to your bank any time. Your turn and the date are on the Circle page.' },
  { re: /^my payment is stuck or pending$|\b(stuck|pending|not reflect|not showing|debited|deducted|failed|missing|didn.?t (get|receive))\b/i, flag: true,
    text: 'Sorry about that. Open Portfolio, then Receipts. If it says Failed, no money was taken. If it says Pending, wait a few minutes and refresh. I have also flagged this for the team. Please send the amount, the time and your circle name so he can check it quickly.' },
  { re: /^do i need kyc \/ id check\?$|\b(kyc|verify|verification|bvn|nin|identity)\b/i,
    text: 'Paga may ask for an ID check on bigger amounts. If the app asks you, follow the steps on screen. If you get stuck, tell us here and the team will help.' },
];
const HOLD = 'Thanks, we got your message. The AjoLabs team will reply here as soon as he is online. You can also tap a question below.';
const HOLD_EVERY = 10 * 60000;

async function load(uid) { try { return JSON.parse((await getBlob(key(uid))) || '[]'); } catch { return []; } }
async function store(uid, msgs) { await putBlob(key(uid), JSON.stringify(msgs.slice(-MAX_MSGS))); }
const msg = (from, text) => ({ id: id(4), from, text, at: Date.now() });

function entry(uid, name) {
  const c = meta(), k = bare(uid);
  if (!c[k]) {
    if (Object.keys(c).length >= MAX_CHATS) { const old = Object.entries(c).sort((a, b) => a[1].lastAt - b[1].lastAt)[0]; if (old) delete c[old[0]]; }
    c[k] = { uid: k, name: name || '', status: 'bot', flagged: false, ownerUnread: 0, userUnread: 0, lastAt: 0, preview: '', times: [], lastHold: 0, lastMail: 0 };
  }
  if (name) c[k].name = name;
  return c[k];
}
const view = (e, msgs) => ({ status: e.status, messages: msgs, quick: QUICK });

async function thread(uid, open) {
  const k = bare(uid), e = meta()[k], msgs = await load(uid);
  if (!e) return { status: 'bot', messages: msgs.length ? msgs : [msg('bot', 'Hi! How can we help? Tap a question below or type your message.')], quick: QUICK, unread: 0 };
  if (open && e.userUnread) { e.userUnread = 0; save(); }
  return { ...view(e, msgs), unread: e.userUnread };
}
function unread(uid) { const e = meta()[bare(uid)]; return e ? e.userUnread : 0; }

// A user writes. Returns the fresh thread.
async function send(uid, user, text) {
  text = clean(text);
  if (!text) throw new Error('Write a message first');
  if (text.length > MAX_TEXT) throw new Error('Keep it under ' + MAX_TEXT + ' characters');
  const e = entry(uid, user.name || user.email || ''), now = Date.now();
  e.times = (e.times || []).filter(t => now - t < 60000);
  if (e.times.length >= PER_MIN) throw new Error('You are sending too fast. Wait a moment.');
  e.times.push(now);
  const msgs = await load(uid);
  if (e.status === 'closed') e.status = 'bot';
  msgs.push(msg('user', text)); e.ownerUnread++; e.lastAt = now; e.preview = text.slice(0, 80);
  if (e.status !== 'human') {                                          // bot holds the user until the owner takes over
    const a = ANSWERS.find(x => x.re.test(text));
    if (a) { msgs.push(msg('bot', a.text)); if (a.flag) e.flagged = true; }
    else if (now - (e.lastHold || 0) > HOLD_EVERY || msgs.length <= 2) { msgs.push(msg('bot', HOLD)); e.lastHold = now; }
  }
  await store(uid, msgs); save();
  if (now - (e.lastMail || 0) > 15 * 60000) { e.lastMail = now; save(); alertOwner(user, text, e.flagged); }
  return { ...view(e, msgs), unread: 0 };
}

function alertOwner(user, text, flagged) {
  const ids = (process.env.ADMIN_UIDS || '').split(',').map(bare).filter(Boolean);
  for (const a of ids) { const u = db.users[a]; if (u && u.email && !u.email.startsWith('demo:')) notify.chatAlert(u.email, user, text, flagged).catch(() => {}); }
}

// ---- owner side ----
function inbox() {
  return Object.values(meta()).sort((a, b) => (b.flagged && b.status !== 'closed') - (a.flagged && a.status !== 'closed') || (b.status !== 'closed') - (a.status !== 'closed') || b.lastAt - a.lastAt)
    .map(e => ({ uid: e.uid, name: e.name || e.uid.slice(0, 8), status: e.status, flagged: !!e.flagged, unread: e.ownerUnread, at: e.lastAt, preview: e.preview }));
}
async function ownerThread(uid) {
  const e = meta()[bare(uid)]; if (!e) throw new Error('Chat not found');
  if (e.ownerUnread) { e.ownerUnread = 0; save(); }
  return { ...view(e, await load(uid)), name: e.name, flagged: !!e.flagged, uid: e.uid };
}
async function ownerReply(uid, text) {
  text = clean(text); if (!text) throw new Error('Write a reply first'); if (text.length > 1500) throw new Error('Keep it under 1500 characters');
  const e = meta()[bare(uid)]; if (!e) throw new Error('Chat not found');
  const msgs = await load(uid);
  if (e.status !== 'human') { e.status = 'human'; msgs.push(msg('bot', (process.env.OWNER_NAME || 'The AjoLabs team') + ' has joined the chat.')); }
  msgs.push(msg('owner', text)); e.userUnread++; e.ownerUnread = 0; e.flagged = false; e.lastAt = Date.now();
  await store(uid, msgs); save();
  const u = db.users[bare(uid)]; if (u && u.email && !u.email.startsWith('demo:') && Date.now() - (e.lastReplyMail || 0) > 10 * 60000) { e.lastReplyMail = Date.now(); save(); notify.chatReply(u, text).catch(() => {}); }
  return { ...view(e, msgs), name: e.name, flagged: false, uid: e.uid };
}
async function takeOver(uid) {
  const e = meta()[bare(uid)]; if (!e) throw new Error('Chat not found');
  if (e.status === 'human') return ownerThread(uid);
  const msgs = await load(uid); e.status = 'human'; e.flagged = false; e.userUnread++;
  msgs.push(msg('bot', (process.env.OWNER_NAME || 'The AjoLabs team') + ' has joined the chat.'));
  await store(uid, msgs); save(); return ownerThread(uid);
}
async function close(uid) {
  const e = meta()[bare(uid)]; if (!e) throw new Error('Chat not found');
  const msgs = await load(uid); e.status = 'closed'; e.flagged = false; e.userUnread++;
  msgs.push(msg('bot', 'This chat was marked solved. Message us any time if you need more help.'));
  await store(uid, msgs); save(); return ownerThread(uid);
}
function ownerUnreadTotal() { return Object.values(meta()).reduce((n, e) => n + (e.status !== 'closed' && e.ownerUnread ? 1 : 0), 0); }

module.exports = { thread, send, unread, inbox, ownerThread, ownerReply, takeOver, close, ownerUnreadTotal, ANSWERS };
