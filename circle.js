// The rules layer: circles, ledger, countdown, deposit, holdback, settlement. No Paga code in here.
const paga = require('./paga');
const notify = require('./notify');
const proof = require('./proof');
const { db, save, id } = require('./store');

const FEE_BPS = 100;                 // 1% service fee (placeholder)
const REBATE_PCT = 10;             // % of each fee set aside to be returned to members who paid every round on time
const POOL_SHARE = 25;               // % of each fee that goes into the circle's default pool (placeholder)
const DAY = 86400000;
const FUND_WINDOW = DAY;             // round 1: 24h for everyone to fund
const DEPOSIT_WINDOW = 2 * DAY;    // everyone has 48h to pay the deposit, then the circle can be cancelled and refunded
const GRACE = DAY;                   // 24h grace after a later round's deadline

const log = (c, text) => c.ledger.push({ at: Date.now(), text });
const now = c => Date.now() + (c.shift || 0);       // demo clock: shift lets us skip time in mock mode
const ngn = n => '₦' + Number(n).toLocaleString('en-NG');

/* ---------- users, wallet, receipts ---------- */
// Short Account ID (8 digits, like an exchange UID). Everyone gets one; people share it so they can be tipped. The long sign-in id stays private.
function ensureAids() {
  const used = new Set(Object.values(db.users).map(u => u.aid).filter(Boolean)); let changed = false;
  for (const u of Object.values(db.users)) if (!u.aid) {
    let a; do { a = String(10000000 + require('crypto').randomInt(90000000)); } while (used.has(a));
    u.aid = a; used.add(a); changed = true;
  }
  if (changed) save();
}
function getUser(uid) { const u = db.users[uid]; if (!u) throw new Error('user not found'); return u; }
function upsertUser(uid, email) {
  const u = (db.users[uid] = db.users[uid] || { uid, email: email || '', name: '', phone: '', bank: null, wallet: 0, finished: 0, defaults: 0, notes: [], receipts: [], created: Date.now() });
  if (email && !u.email) u.email = email; ensureAids(); save(); return u;
}
function profile(uid, { name, phone, bank, embAddr }) {
  const u = getUser(uid);
  // Display only. This address comes from the browser, so it never moves money.
  if (embAddr != null) { if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(String(embAddr))) throw new Error('Bad wallet address'); if (!u.emb || u.emb.address !== embAddr) u.emb = { address: String(embAddr), at: Date.now(), network: 'devnet' }; }
  if (name != null) u.name = String(name).trim().slice(0, 40);
  if (phone != null) u.phone = String(phone).replace(/\s/g, '').slice(0, 20);
  if (bank) {
    if (!/^\d{10}$/.test(bank.account || '')) throw new Error('Account number must be 10 digits');
    if (!bank.code) throw new Error('Pick a bank');
    u.bank = { code: bank.code, name: bank.name || '', account: bank.account };
  }
  save(); return pub(u);
}
// Test money only: set every user's naira balance to 0. Circles, receipts and points are not touched.
function burnBalances(confirm) {
  if (confirm !== 'BURN') throw new Error('Type BURN to confirm');
  let users = 0, total = 0;
  for (const u of Object.values(db.users)) {
    const w = Math.max(0, Math.round(u.wallet || 0)); if (!w) continue;
    u.wallet = 0; users++; total += w;
    if (!String(u.uid).startsWith('bot:')) receipt(u.uid, { title: 'Test balance reset', summary: `Your test balance of ₦${w.toLocaleString('en-NG')} was reset to ₦0.`, reference: 'rst-' + id(4), kind: 'wallet' });
  }
  db.meta = db.meta || {}; db.meta.burned = { at: Date.now(), users, total }; save(); return { users, total };
}
/* ---------- tags (@name) and sending to a tag. Moves naira between balances, no limit, small fee to the owner. ---------- */
const SEND = { bps: 25, min: 10, max: 100, minAmt: 10, otpAbove: 5000 };   // sends above this need an email code
const RESERVED = ['admin', 'ajolabs', 'ajolab', 'support', 'help', 'official', 'team', 'staff', 'moderator', 'paga', 'privy', 'solana', 'root', 'system'];
const cleanTag = t => String(t || '').trim().replace(/^@/, '').toLowerCase();
const sendFee = amount => Math.min(SEND.max, Math.max(SEND.min, Math.round(amount * SEND.bps / 10000)));
const byTag = t => Object.values(db.users).find(u => u.tag === t);
const shortName = n => { const p = String(n || '').trim().split(/\s+/).filter(Boolean); return !p.length ? '' : p.length > 1 ? p[0] + ' ' + p[p.length - 1][0].toUpperCase() + '.' : p[0]; };
function claimTag(uid, tag) {
  const u = getUser(uid); if (u.tag) throw new Error('You already have a tag: @' + u.tag);
  const t = cleanTag(tag);
  if (!/^[a-z0-9_]{3,15}$/.test(t)) throw new Error('Use 3 to 15 letters, numbers or underscore');
  if (RESERVED.includes(t) || /ajolab/.test(t)) throw new Error('That tag is reserved');
  if (byTag(t)) throw new Error('That tag is taken');
  u.tag = t; u.tagAt = Date.now(); save(); return pub(u);
}
function tagLookup(uid, tag) {
  const t = cleanTag(tag), to = t && byTag(t); if (!to) throw new Error('No one has that tag');
  if (to.uid === uid) throw new Error('That is your own tag');
  return { tag: to.tag, name: shortName(to.name) || 'AjoLabs user' };
}
function sendToTag(fromUid, tag, amount, key) {
  const from = getUser(fromUid); amount = Math.floor(Number(amount));
  const ref = 'snd-' + fromUid + '-' + String(key || id(6)).replace(/[^\w-]/g, '').slice(0, 40);
  if (db.refs[ref]) return { me: pub(from), duplicate: true };                 // same tap sent twice: only the first one counts
  const t = tagLookup(fromUid, tag), to = byTag(t.tag);
  if (!(amount >= SEND.minAmt)) throw new Error('Minimum is ' + ngn(SEND.minAmt));
  const fee = sendFee(amount);
  if (amount + fee > from.wallet) throw new Error('Not enough in your balance. You need ' + ngn(amount + fee) + ' with the fee.');
  from.wallet -= amount + fee; to.wallet += amount; feeBook().kept += fee;
  db.refs[ref] = { send: true, done: true, from: fromUid, to: to.uid, amount, fee };
  receipt(fromUid, { title: 'Money sent', summary: `You sent ${ngn(amount)} to @${to.tag}. Fee ${ngn(fee)}.`, amount: amount + fee, reference: ref, kind: 'send' });
  receipt(to.uid, { title: 'Money received', summary: `@${from.tag || shortName(from.name) || 'Someone'} sent you ${ngn(amount)}. It is in your balance.`, amount, reference: ref, kind: 'send' });
  save(); return { me: pub(from), to: t, amount, fee };
}
/* ---------- owner announcement by email. Each key sends at most once per person. ---------- */
const notifyMod = () => require('./notify');
let announceRun = null;
function announceTargets(key) {
  db.meta = db.meta || {}; db.meta.announced = db.meta.announced || {}; const done = db.meta.announced[key] || [], seen = new Set(done.map(d => ((db.users[d] || {}).email || '').toLowerCase())), out = [];
  for (const u of Object.values(db.users)) {
    if (String(u.uid).startsWith('bot:') || !u.email || u.email.startsWith('demo:') || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(u.email)) continue;
    const e = u.email.toLowerCase(); if (seen.has(e) || done.includes(u.uid)) continue; seen.add(e); out.push(u);
  }
  return out;
}
function announce(adminUid, { subject, body, test, key, confirm }) {
  const n = notifyMod(); if (!n.enabled) throw new Error('Email is not set up on the server yet');
  subject = String(subject || '').trim(); body = String(body || '').trim();
  if (!subject || body.length < 10) throw new Error('Write a subject and a message');
  if (test) { const me = getUser(adminUid); if (!me.email || me.email.startsWith('demo:')) throw new Error('Your account has no email'); n.announce(me, '[Test] ' + subject, body); return { test: true, to: me.email }; }
  if (confirm !== 'SEND') throw new Error('Type SEND to confirm');
  key = String(key || 'a' + Date.now()).replace(/[^\w-]/g, '').slice(0, 40);
  if (announceRun && !announceRun.done) throw new Error('A send is already running');
  const list = announceTargets(key); if (!list.length) return { total: 0, started: false };
  const run = announceRun = { key, total: list.length, sent: 0, failed: 0, done: false };
  (async () => { for (const u of list) { const ok = await n.announce(u, subject, body); if (ok) { run.sent++; (db.meta.announced[key] = db.meta.announced[key] || []).push(u.uid); } else run.failed++; if ((run.sent + run.failed) % 10 === 0) save(); } run.done = true; save(); })().catch(() => { run.done = true; });
  return { total: list.length, started: true, key };
}
const announceStatus = () => announceRun || { total: 0, sent: 0, failed: 0, done: true };
// A receipt is a record of money that moved. It also shows up as a notification and goes to email.
function receipt(uid, rc) {
  const u = db.users[uid]; if (!u) return;
  rc = { id: 'RC-' + id(3).toUpperCase(), at: Date.now(), status: 'Successful', ...rc };
  u.receipts.unshift(rc); u.notes.unshift({ id: rc.id, at: rc.at, title: rc.title, text: rc.summary, receipt: rc.id, read: false });
  u.receipts.length = Math.min(u.receipts.length, 200); u.notes.length = Math.min(u.notes.length, 200);
  notify.email(u, rc); return rc;
}
const pub = u => ({ uid: u.uid, aid: u.aid || (ensureAids(), u.aid), email: u.email, name: u.name, phone: u.phone, bank: u.bank, wallet: u.wallet, finished: u.finished, defaults: u.defaults,
  tag: u.tag || null, send: SEND, tier: tierOf(u), ajo: scoreOf(u), points: pointsOf(u), wd: { bps: WD.bps, min: WD.min, max: WD.max, free: wdFree(u) }, account: u.account || null, connector: !!u.connector, sol: u.sol || null, emb: u.emb || null, mandate: freshMandate(u) ? { status: u.mandate.status, bank: u.mandate.bank || null } : null, notes: u.notes, receipts: u.receipts });

// Paga reports the final result of a bank transfer. If it failed, the money goes back to the user's balance.
function payoutResult(reference, code) {
  const r = db.refs[reference]; if (!r || !r.withdraw || r.refunded || code == null || code === '' || !Number.isFinite(Number(code)) || Number(code) === 0) return;   // no clear failure code: never refund
  r.refunded = true; const u = getUser(r.uid); u.wallet += r.amount;
  if (r.fee) feeBook().kept -= r.fee; if (r.free) delete u.wdFree;                 // a failed transfer gives back the fee and the free one
  receipt(r.uid, { title: 'Transfer failed', summary: `Your ${ngn(r.amount)} transfer to the bank did not go through. The money is back in your balance.`, amount: r.amount, reference, status: 'Failed' }); save();
}
// A bank connected in the other mode (simulation vs live) is not real here: forget it so the user can connect again.
function freshMandate(u) { if (u.mandate && (u.mandate.mode || 'mock') !== (paga.MODE === 'mock' ? 'mock' : 'live')) { delete u.mandate; } return u.mandate; }
function userByAccount(number) { return Object.values(db.users).find(u => u.account && u.account.number === number); }

// Each user's own Paga account number. Money sent to it lands in their AjoLabs balance.
async function account(uid) {
  const u = getUser(uid);
  if (paga.MODE !== 'mock' && u.account && /\(test\)/i.test(u.account.bank || '')) u.account = null;   // a fake account saved in test mode: make a real one
  if (!u.account) {
    if (!u.name) throw new Error('Add your name first');
    u.account = await paga.createAccount({ uid, name: u.name, email: u.email, phone: u.phone });
    if (!u.welcomed) { u.welcomed = Date.now(); notify.welcome(u, u.account).catch(() => {}); }   // new user: welcome email with their account number
    save();
  }
  return pub(u);
}
// Called after sign-up details are saved: make the account number now so the welcome email goes out straight away.
function welcome(uid) { const u = getUser(uid); if (u.account || u.welcomed || !u.name) return Promise.resolve(); return account(uid).catch(() => {}); }
// Called when Paga confirms a transfer into a user's account (or by the mock). Safe to call twice.
function fund(uid, amount, reference) {
  const u = getUser(uid); amount = Math.floor(Number(amount)); reference = reference || 'fund-' + id(5);
  if (!(amount > 0)) throw new Error('Enter an amount');
  if (db.refs[reference]) return pub(u);
  db.refs[reference] = { fund: true, done: true }; u.wallet += amount;
  receipt(uid, { title: 'Balance funded', summary: `${ngn(amount)} was added to your balance from your Paga account.`, amount, reference, kind: 'fund' });
  save(); return pub(u);
}
// Fund the balance through Paga Checkout. The balance is credited when Paga confirms the payment.
async function startCheckout(uid, amount) {
  const u = getUser(uid); amount = Math.floor(Number(amount));
  if (!(amount >= 100)) throw new Error('Enter at least ₦100');
  const reference = 'chk-' + id(8);
  db.refs[reference] = { fundCheckout: true, uid, amount, done: false };
  const r = await paga.requestPayment({ reference, amount, payerName: u.name, payerPhone: u.phone, payerEmail: u.email });
  save(); return { reference, checkoutUrl: r.checkoutUrl || (r.raw && (r.raw.redirectUrl || r.raw.checkoutUrl || r.raw.paymentUrl)) || null, raw: r.raw };
}
// Pay a deposit or round from the user's balance, no checkout page needed.
// One money action per person at a time, so two quick taps can't both pass the balance check.
const _locks = {};
function withLock(key, fn) {
  const prev = _locks[key] || Promise.resolve();
  const run = prev.catch(() => {}).then(fn);
  _locks[key] = run.catch(() => {});
  run.finally(() => { if (_locks[key] === _p) delete _locks[key]; }).catch(() => {});
  const _p = _locks[key];
  return run;
}
function payFromBalance(cid, memberId, uid, kind = 'round') { return withLock('u:' + uid, () => _payFromBalance(cid, memberId, uid, kind)); }
async function _payFromBalance(cid, memberId, uid, kind) {
  const c = get(cid), u = getUser(uid);
  if (u.wallet < c.amount) throw new Error(`Your balance is ${ngn(u.wallet)}. Add ${ngn(c.amount - u.wallet)} more to your Paga account first.`);
  const r = await requestPayment(cid, memberId, kind, true);
  u.wallet -= c.amount; save();
  try {
    const out = await markPaid(r.reference);
    if (out && out.duplicate) { u.wallet += c.amount; save(); }   // already paid: give the money back
    return out;
  } catch (e) { u.wallet += c.amount; save(); throw e; }
}

// Bank transfer fee: 0.5% of the amount, at least ₦30 and at most ₦200, taken out of the amount sent. The first bank transfer of each month is free.
const WD = { bps: 50, min: 30, max: 200 };
const wdFee = amount => Math.min(WD.max, Math.max(WD.min, Math.round(amount * WD.bps / 10000)));
const monthKey = () => new Date().toISOString().slice(0, 7);
const wdFree = u => u.wdFree !== monthKey();
function withdraw(uid, amount) { return withLock('u:' + uid, () => _withdraw(uid, amount)); }
async function _withdraw(uid, amount) {
  const u = getUser(uid); amount = Math.floor(Number(amount));
  if (!(amount >= 100)) throw new Error('Minimum transfer is ₦100');
  if (!u.bank) throw new Error('Add your bank account first');
  if (amount > u.wallet) throw new Error('Not enough in your balance');
  if (paga.MODE !== 'mock' && !/^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(u.bank.code || '')) throw new Error('Please choose your bank again (Account > Bank > Change). It was saved before Paga went live.');
  const free = wdFree(u), fee = free ? 0 : wdFee(amount), net = amount - fee;
  const reference = 'wd-' + id(5); u.wallet -= amount; db.refs[reference] = { withdraw: true, uid, amount, refunded: false }; save();
  try {
    const r = await paga.payout({ reference, amount: net, bankCode: u.bank.code, accountNumber: u.bank.account, name: u.name || u.email, phone: u.phone, email: u.email });
    if (fee) { feeBook().kept += fee; db.refs[reference].fee = fee; } else { u.wdFree = monthKey(); db.refs[reference].free = true; }
    receipt(uid, { title: 'Transfer to bank', summary: `${ngn(net)} sent to account ending ${u.bank.account.slice(-4)} through Paga.` + (fee ? ` A transfer fee of ${ngn(fee)} was taken from the ${ngn(amount)}.` : ' This one was free: your first transfer of the month.'), amount, reference, kind: 'withdraw', status: r.status === 'SUCCESS' ? 'Successful' : r.status });
  } catch (e) { if (!db.refs[reference].refunded) { u.wallet += amount; db.refs[reference].refunded = true; save(); } throw new Error('Transfer failed, your money is still in your balance. ' + e.message); }
  save(); return pub(u);
}

// The owner's fee book. 'kept' is the part of each service fee that is AjoLabs' own (the rest goes into the circle's default pool).
// First time it is read, past fees are counted in from the saved payout receipts.
function feeBook() {
  db.meta = db.meta || {};
  if (!db.meta.fees) { let kept = 0; for (const u of Object.values(db.users)) for (const r of u.receipts || []) if (r.kind === 'payout' && r.fee && r.status === 'Successful') kept += r.fee - Math.floor(r.fee * POOL_SHARE / 100); db.meta.fees = { kept, claimed: 0, claims: [] }; save(); }
  return db.meta.fees;
}
const feeStatus = () => { const f = feeBook(); return { kept: f.kept, claimed: f.claimed, claimable: Math.max(0, f.kept - f.claimed), poolShare: POOL_SHARE, claims: f.claims.slice(-10).reverse() }; };
// Move everything claimable into the owner's own balance. The amount is worked out here, so a double tap cannot claim twice.
function claimFees(uid) {
  const f = feeBook(), amount = Math.max(0, f.kept - f.claimed); if (amount < 1) throw new Error('Nothing to claim yet');
  const u = getUser(uid); f.claimed += amount; f.claims.push({ at: Date.now(), amount, uid }); u.wallet += amount;
  receipt(uid, { title: 'Fees claimed', summary: `You claimed ${ngn(amount)} of AjoLabs service fees into your balance.`, amount, reference: 'fee-' + id(5), kind: 'claim' });
  save(); return { claimed: amount, me: pub(u) };
}

// The owner tips a user straight from their own balance, by the user's Account ID (their uid). Moves money between two balances, nothing else.
const bareId = s => String(s || '').trim().replace(/^did:privy:/, '');
function findUser(q) {
  q = String(q || '').trim(); if (!q) return null; ensureAids();
  return Object.values(db.users).find(u => !String(u.uid).startsWith('bot:') && (u.aid === q || (q.includes('@') && u.email && u.email.toLowerCase() === q.toLowerCase()) || u.uid === q || bareId(u.uid) === bareId(q) || (u.account && u.account.number === q))) || null;
}
// Owner payroll helper: real users (not demo, not you), 50 per page, so the whole list can be paid one page at a time
function payees(fromUid, page) {
  ensureAids();
  const all = Object.values(db.users).filter(u => u.uid !== fromUid && u.aid && u.email && !String(u.email).startsWith('demo:')).sort((a, b) => (a.created || 0) - (b.created || 0) || String(a.aid).localeCompare(b.aid));
  const pages = Math.max(1, Math.ceil(all.length / 50)), p = Math.min(Math.max(1, Math.floor(Number(page)) || 1), pages);
  return { page: p, pages, total: all.length, rows: all.slice((p - 1) * 50, p * 50).map(u => ({ aid: u.aid, name: u.name || '(no name yet)' })) };
}
function tipTarget(fromUid, q) {
  const to = findUser(q); if (!to) throw new Error('No user with that Account ID or email');
  if (to.uid === fromUid) throw new Error('You cannot tip yourself');
  return { uid: to.uid, aid: to.aid, name: to.name || '(no name yet)', email: to.email && !to.email.startsWith('demo:') ? to.email.replace(/^(.).*(@.*)$/, '$1***$2') : '' };
}
function tip(fromUid, q, amount, note, key) {
  const from = getUser(fromUid); amount = Math.floor(Number(amount));
  const ref = 'tip-' + String(key || id(6)).replace(/[^\w-]/g, '').slice(0, 40);
  if (db.refs[ref]) return { me: pub(from), duplicate: true };                 // same tap sent twice: only the first one counts
  const t = tipTarget(fromUid, q), to = getUser(t.uid);
  if (!(amount >= 100)) throw new Error('Minimum tip is ₦100');
  if (amount > from.wallet) throw new Error('Not enough in your balance');
  note = String(note || '').trim().replace(/\s+/g, ' ').slice(0, 80);
  from.wallet -= amount; to.wallet += amount; db.refs[ref] = { tip: true, done: true, from: fromUid, to: to.uid, amount };
  const who = to.name || 'the user';
  receipt(fromUid, { title: 'Tip sent', summary: `You tipped ${who} ${ngn(amount)} from your balance.` + (note ? ` Note: ${note}` : ''), amount, reference: ref, kind: 'tip' });
  receipt(to.uid, { title: 'Tip received', summary: `You received a ${ngn(amount)} tip from AjoLabs. It is in your balance.` + (note ? ` Note: ${note}` : ''), amount, reference: ref, kind: 'tip' });
  save(); return { me: pub(from), to: { name: to.name || '', amount } };
}

// Pay several users at once (payroll). Everything is checked first; if any row is wrong or the total is too big, nothing moves.
function payMany(fromUid, items, note, key, dry) {
  const from = getUser(fromUid); items = Array.isArray(items) ? items : [];
  if (!items.length) throw new Error('Add at least one person');
  if (items.length > 50) throw new Error('At most 50 people at a time');
  const seen = new Set(); let total = 0, bad = 0;
  const rows = items.map(it => {
    const amount = Math.floor(Number(it.amount)), r = { to: String(it.to || '').trim(), amount };
    try {
      const t = tipTarget(fromUid, r.to);
      if (seen.has(t.uid)) throw new Error('Listed twice'); seen.add(t.uid);
      if (!(amount >= 100)) throw new Error('Minimum is ₦100');
      Object.assign(r, { uid: t.uid, aid: t.aid, name: t.name, email: t.email }); total += amount;
    } catch (e) { r.error = e.message; bad++; }
    return r;
  });
  const first = db.refs['tip-' + String(key).replace(/[^\w-]/g, '').slice(0, 30) + '-0'];
  if (!dry && first) return { ok: true, duplicate: true, me: pub(from), rows, total };      // same confirm sent twice: only the first one counts
  if (!bad && total > from.wallet) return { ok: false, rows, total, balance: from.wallet, error: 'The total is more than your balance' };
  if (bad) return { ok: false, rows, total, balance: from.wallet, error: bad + (bad === 1 ? ' row needs' : ' rows need') + ' fixing' };
  if (dry) return { ok: true, rows, total, balance: from.wallet };
  rows.forEach((r, i) => tip(fromUid, r.uid, r.amount, note, String(key).replace(/[^\w-]/g, '').slice(0, 30) + '-' + i));
  return { ok: true, rows, total, me: pub(from) };
}

// Send naira from the balance to the user's connected Solana wallet, as devnet SOL at the fixed demo rate.
function withdrawToWallet(uid, amount, token = 'SOL') { return withLock('u:' + uid, () => _withdrawToWallet(uid, amount, token)); }
async function _withdrawToWallet(uid, amount, token) {
  const sw = require('./solsend'), u = getUser(uid); amount = Math.floor(Number(amount)); token = token === 'USDC' ? 'USDC' : 'SOL';
  if (!u.sol) throw new Error('Connect a wallet first');
  if (!(amount >= 500)) throw new Error('Minimum transfer to a wallet is ₦500');
  if (amount > u.wallet) throw new Error('Not enough in your balance');
  const lamports = token === 'SOL' ? sw.toLamports(amount) : 0, units = token === 'USDC' ? sw.toUnits(amount) : 0;
  if (token === 'SOL' ? lamports < 1000 : units < 10000) throw new Error('That amount is too small');
  if ((await sw.balance()) < (token === 'SOL' ? lamports : 0) + sw.FEE + (token === 'USDC' ? 2100000 : 0)) { sw.topUp(); throw new Error('Wallet payouts are being topped up. Please try again in a few minutes.'); }
  if (token === 'USDC' && (await sw.usdcBalance()) < units) throw new Error('Wallet payouts in USDC are being topped up. Please try again later, or choose SOL.');
  const reference = 'wo-' + id(5); u.wallet -= amount; db.refs[reference] = { walletOut: true, token, uid, amount, lamports, units, to: u.sol.address, at: Date.now(), done: false }; save();
  let sig; try { sig = token === 'USDC' ? await sw.sendUsdc(u.sol.address, units) : await sw.send(u.sol.address, lamports); }
  catch (e) { u.wallet += amount; delete db.refs[reference]; save(); throw new Error('Transfer failed, your money is still in your balance. ' + e.message); }
  db.refs[reference].sig = sig; save();
  for (let i = 0; i < 10; i++) { await new Promise(r => setTimeout(r, 2000)); const st = await sw.status(sig).catch(() => 'waiting'); if (st !== 'waiting') { await settleWalletOut(reference, st); break; } }
  save(); return pub(u);
}

// A receipt for coins the user sent out of their own wallet. The user signs that transfer in their wallet, so the record is built
// only from what Solana says happened: it must have succeeded and the wallet that paid must be the user's own.
async function walletSentReceipt(uid, signature) {
  const sol = require('./sol'), u = getUser(uid), sig = String(signature || '');
  if (!/^[1-9A-HJ-NP-Za-km-z]{60,100}$/.test(sig)) throw new Error('Not a valid transaction');
  if (!u.sol) throw new Error('Connect a wallet first');
  const key = 'ww-' + sig; if (db.refs[key]) return pub(u);
  const tx = await sol.rpc('getTransaction', [sig, { encoding: 'jsonParsed', maxSupportedTransactionVersion: 0, commitment: 'confirmed' }]).catch(() => null);
  if (!tx || !tx.meta) return Object.assign(pub(u), { pending: true });      // not confirmed yet: the app asks again
  if (tx.meta.err) throw new Error('That transfer did not go through');
  const keys = tx.transaction.message.accountKeys.map(k => k.pubkey || k);
  if (keys[0] !== u.sol.address) throw new Error('That transfer was not sent from your wallet');
  const mint = sol.config().usdcMint, me = u.sol.address, pre = tx.meta.preTokenBalances || [], post = tx.meta.postTokenBalances || [];
  const bal = (list, owner) => list.filter(b => b.owner === owner && b.mint === mint).reduce((n, b) => n + Number(b.uiTokenAmount.amount), 0);
  let token, amountTxt, usd, to = '';
  const usdcOut = (bal(pre, me) - bal(post, me)) / 1e6;
  if (usdcOut > 0) {
    token = 'USDC'; usd = usdcOut; amountTxt = usdcOut.toFixed(2) + ' USDC';
    const r = post.find(b => b.mint === mint && b.owner !== me && Number(b.uiTokenAmount.amount) > (pre.find(p => p.accountIndex === b.accountIndex) ? Number(pre.find(p => p.accountIndex === b.accountIndex).uiTokenAmount.amount) : 0)); to = r ? r.owner : '';
  } else {
    const lam = tx.meta.preBalances[0] - tx.meta.postBalances[0] - tx.meta.fee; if (!(lam > 0)) throw new Error('No coins left your wallet in that transfer');
    token = 'SOL'; usd = lam / 1e9 * sol.config().solUsd; amountTxt = (lam / 1e9).toFixed(4) + ' SOL';
    const ins = (tx.transaction.message.instructions || []).find(i => i.parsed && i.parsed.type === 'transfer' && i.parsed.info && i.parsed.info.destination); to = ins ? ins.parsed.info.destination : '';
  }
  db.refs[key] = { walletSent: true, uid, sig, at: Date.now() };
  const short = to ? to.slice(0, 4) + '...' + to.slice(-4) : 'another wallet';
  receipt(uid, { title: 'Sent from wallet', summary: `You sent ${amountTxt} (about $${usd.toFixed(2)}, devnet) from your wallet to ${short}.`, reference: 'ww-' + sig.slice(0, 12), kind: 'wallet-out', sig });
  save(); return pub(u);
}
// Finish a wallet transfer once Solana has answered: tell the user, or give the money back if it failed.
async function settleWalletOut(reference, st) {
  const r = db.refs[reference]; if (!r || !r.walletOut || r.done) return; r.done = true;
  const u = getUser(r.uid), sol = r.token === 'USDC' ? (r.units / 1e6).toFixed(2) + ' USDC' : (r.lamports / 1e9).toFixed(4) + ' SOL', short = r.to.slice(0, 4) + '...' + r.to.slice(-4);
  if (st === 'ok') receipt(r.uid, { title: 'Sent to wallet', summary: `${ngn(r.amount)} was sent to your wallet ${short} as ${sol} (devnet) at the demo rate.`, amount: r.amount, reference, kind: 'withdraw', sig: r.sig });
  else { u.wallet += r.amount; receipt(r.uid, { title: 'Wallet transfer failed', summary: `Your ${ngn(r.amount)} transfer to your wallet did not go through. The money is back in your balance.`, amount: r.amount, reference, status: 'Failed', kind: 'withdraw' }); }
  save();
}
// Called every minute: close wallet transfers that were still waiting. A transaction that is not found after 3 minutes can no longer land.
async function reconcileWalletOut() {
  const sw = require('./solsend');
  for (const [ref, r] of Object.entries(db.refs)) {
    if (!r.walletOut || r.done || !r.sig) continue;
    const st = await sw.status(r.sig).catch(() => 'waiting');
    if (st !== 'waiting') await settleWalletOut(ref, st); else if (Date.now() - r.at > 3 * 60000) await settleWalletOut(ref, 'failed');
  }
}

/* ---------- trust tiers ---------- */
function tierOf(u) {
  let pct = u.finished >= 3 ? 2 : u.finished >= 1 ? 5 : 10;
  let label = u.finished >= 3 ? '3+ circles finished' : u.finished >= 1 ? '1 to 2 circles finished' : 'New member';
  if (u.defaults > 0) { pct = Math.min(25, pct + 5 * u.defaults); label += ` + ${u.defaults} default mark${u.defaults > 1 ? 's' : ''}`; }
  return { pct, label };
}
const tier = uid => tierOf(getUser(uid));

/* ---------- Ajo Score: built from payment history, finished circles and default marks ---------- */
// Every round payment is kept as on time or late. A missed payment is a default mark (counted once, on the user).
function noteRound(uid, c, onTime) {
  const u = db.users[uid]; if (!u) return;
  u.history = u.history || [];
  u.history.unshift({ at: Date.now(), cid: c.id, round: c.round, onTime: !!onTime });
  u.history.length = Math.min(u.history.length, 200);
}
function scoreOf(u) {
  const h = u.history || [], onTime = h.filter(x => x.onTime).length, late = h.length - onTime, missed = u.defaults || 0, finished = u.finished || 0;
  if (!h.length && !finished && !missed) return { score: null, level: 'New', onTime: 0, late: 0, missed: 0, finished: 0 };
  const score = Math.max(0, Math.min(100, 50 + Math.min(30, 2 * onTime) + Math.min(20, 10 * finished) - 3 * late - 15 * missed));
  const level = score >= 85 ? 'Trusted' : score >= 60 ? 'Reliable' : score >= 40 ? 'Building' : 'At risk';
  return { score, level, onTime, late, missed, finished };
}

/* ---------- Points: earned for finishing, never bought, no cash value ---------- */
// +10 per on-time payment, +100 when a circle is finished, +50 to the circle's creator when a member finishes their very first circle (capped).
const PTS = { ontime: 10, finished: 100, invite: 50 }, INVITE_CAP = 500;
function award(uid, kind, amt, cid, key) {
  const u = db.users[uid]; if (!u || !(amt > 0)) return 0;
  const p = (u.points = u.points || { total: 0, log: [] });
  if (p.log.some(e => e.k === key)) return 0;                                   // the same event never counts twice
  if (kind === 'invite') { const got = p.log.filter(e => e.kind === 'invite').reduce((a, e) => a + e.amt, 0); amt = Math.min(amt, INVITE_CAP - got); if (amt <= 0) return 0; }
  p.total += amt; p.log.unshift({ at: Date.now(), kind, amt, cid, k: key }); p.log.length = Math.min(p.log.length, 200);
  return amt;
}
const pointsOf = u => { const p = u.points || { total: 0, log: [] }; return { total: p.total, recent: p.log.slice(0, 6).map(e => ({ at: e.at, kind: e.kind, amt: e.amt })) }; };
function leaderboard(uid) {
  const all = Object.values(db.users).filter(u => u.points && u.points.total > 0 && u.name)
    .sort((a, b) => b.points.total - a.points.total || (a.created || 0) - (b.created || 0));
  const short = n => { const p = String(n).trim().split(/\s+/); return p.length > 1 ? p[0] + ' ' + p[p.length - 1][0].toUpperCase() + '.' : p[0]; };
  const rows = all.slice(0, 20).map((u, i) => ({ rank: i + 1, name: u.tag ? '@' + u.tag : short(u.name), points: u.points.total, you: u.uid === uid }));
  const at = all.findIndex(u => u.uid === uid), me = db.users[uid];
  return { rows, me: { rank: at >= 0 ? at + 1 : null, points: me && me.points ? me.points.total : 0 }, total: all.length };
}

/* ---------- circle lifecycle ---------- */
function get(cid) { const c = db.circles[cid]; if (!c) throw new Error('circle not found'); return c; }

const GOALS = ['rent', 'school', 'detty', 'business', 'owambe', 'emergency'];   // what a circle is saving for (optional)
function createCircle({ name, amount, maxMembers, cycleDays, goal }, uid) {
  amount = Number(amount); maxMembers = Number(maxMembers); cycleDays = Number(cycleDays);
  if (!Number.isSafeInteger(amount) || amount < 100 || amount > 10000000) throw new Error('amount must be a whole number of naira, from ₦100 to ₦10,000,000');
  if (!Number.isInteger(maxMembers) || maxMembers < 3 || maxMembers > 10) throw new Error('circle size must be 3 to 10');
  if (![7, 14, 30].includes(cycleDays)) throw new Error('cycleDays must be 7, 14 or 30');
  const c = { id: id(4), name, amount, maxMembers, cycleDays, members: [], round: 1, status: 'filling',
              startAt: null, cycleStartAt: null, shift: 0, pool: 0, shortfall: 0, ledger: [], owner: uid, created: Date.now(), goal: GOALS.includes(goal) ? goal : null };
  name = String(name || '').trim().slice(0, 40); if (!name) throw new Error('Give the circle a name'); c.name = name;
  db.circles[c.id] = c; joinCircle(c.id, uid); log(c, `${getUser(uid).name} created the circle`);
  save(); return c;
}

function joinCircle(cid, uid) {
  const c = get(cid), u = getUser(uid);
  if (!u.name) throw new Error('Add your name first');
  if (c.members.some(m => m.uid === uid)) throw new Error('You are already in this circle');
  if (c.status !== 'filling') throw new Error('circle already started');
  if (c.members.length >= c.maxMembers) throw new Error('circle is full');
  c.members.push({ id: id(3), uid, name: u.name, slot: c.members.length + 1,
                   paid: false, covered: false, defaulted: false, deposit: 0, hb: 0, hbTotal: 0, released: 0 });
  log(c, `${u.name} joined (seat ${c.members.length})`);
  if (c.members.length === c.maxMembers) { c.status = 'deposits'; c.depositsAt = now(c); log(c, `All seats taken. Everyone pays a ${ngn(c.amount)} deposit to start. They have 48 hours.`); }
  save(); return c;
}

// Deadline for the current round. The countdown restarts fresh after every payout.
const deadline = c => c.round === 1 ? c.startAt + FUND_WINDOW : c.cycleStartAt + c.cycleDays * DAY;
const graceEnd = c => deadline(c) + (c.round === 1 ? 0 : GRACE);
/* ---------- direct debit: connect a bank once, then AjoLabs tops up the balance from it when a payment is due ---------- */
async function startMandate(uid) {
  const u = getUser(uid); freshMandate(u);
  if (u.mandate && u.mandate.status === 'APPROVED') throw new Error('Your bank is already connected');
  const reference = 'DD-' + id(6), accountReference = ('AJODD' + id(8)).toUpperCase();
  u.mandate = { ref: reference, accountReference, status: 'PENDING', mode: paga.MODE === 'mock' ? 'mock' : 'live' }; db.refs[reference] = { mandate: true, uid };
  const r = await paga.setupMandate({ reference, accountReference, amountLimit: 500000, payerPhone: u.phone, payerEmail: u.email && !u.email.startsWith('demo:') ? u.email : undefined, payerName: u.name });
  save(); return r;
}
function mandateEvent(b) {       // callback from Paga: VERIFIED, then APPROVED (or REJECTED)
  const ref = db.refs[b.referenceNumber]; if (!ref || !ref.mandate) return;
  const u = getUser(ref.uid), st = String(b.mandateStatus || '').toUpperCase(); if (!st) return;
  const was = u.mandate.status; u.mandate.status = st; if (b.bankName) u.mandate.bank = b.bankName + (b.accountNumber ? ' ' + String(b.accountNumber).slice(-4) : '');
  if (st === 'APPROVED' && was !== 'APPROVED') receipt(ref.uid, { title: 'Bank connected', summary: `Direct debit is on. AjoLabs can top up your balance from ${u.mandate.bank || 'your bank'} when a payment is due.`, reference: b.referenceNumber, kind: 'mandate' });
  if (st === 'REJECTED') receipt(ref.uid, { title: 'Bank not connected', summary: 'Your bank declined direct debit. You can try again.', reference: b.referenceNumber, status: 'Failed', kind: 'mandate' });
  save();
}
// Charge the connected bank for the shortfall. Paga confirms later by callback; the balance is credited then.
async function debitFor(uid, amount, why) {
  const u = getUser(uid); if (!freshMandate(u) || u.mandate.status !== 'APPROVED') return false;
  const reference = 'CHG-' + id(6); db.refs[reference] = { charge: true, uid, amount, done: false };
  try { const r = await paga.chargeMandate({ reference, amount, accountReference: u.mandate.accountReference }); save(); if (r.mock) chargeDone({ referenceNumber: reference, statusCode: '0', statusMessage: 'SUCCESSFUL' }); return true; }
  catch (e) { delete db.refs[reference]; console.error('debit failed', e.message); receipt(uid, { title: 'Direct debit failed', summary: `We could not charge your bank for ${why}: ${e.message}`, amount, reference, status: 'Failed', kind: 'mandate' }); save(); return false; }
}
function chargeDone(b) {
  const ref = db.refs[b.referenceNumber]; if (!ref || !ref.charge || ref.done) return;
  const ok = String(b.statusCode) === '0' && /success/i.test(b.statusMessage || 'SUCCESSFUL');
  ref.done = true;
  if (ok) { fund(ref.uid, ref.amount, 'fund-' + b.referenceNumber); autoPay.pending = true; }
  else { receipt(ref.uid, { title: 'Direct debit failed', summary: `Your bank charge of ${ngn(ref.amount)} did not go through.`, amount: ref.amount, reference: b.referenceNumber, status: 'Failed', kind: 'mandate' }); save(); }
}

// Auto-pay: a member switches it on and their balance pays each deposit/round for them as soon as it is due.
async function autoPay(cid) {
  const c = get(cid);
  for (const m of c.members) {
    if (!m.auto) continue;
    const kind = c.status === 'deposits' && !m.deposit ? 'deposit' : c.status === 'active' && !m.paid ? 'round' : null;
    if (!kind) continue;
    const u = db.users[m.uid]; if (!u) continue;
    if (u.wallet < c.amount) {
      const key = `${kind}:${c.round}`;
      if (u.mandate && u.mandate.status === 'APPROVED') { if (m.autoDebit !== key) { m.autoDebit = key; save(); await debitFor(m.uid, c.amount - u.wallet, c.name); if (u.wallet >= c.amount) { try { await payFromBalance(cid, m.id, m.uid, kind); receipt(m.uid, { title: 'Auto-paid', summary: `${ngn(c.amount)} was paid automatically for ${c.name} from your bank.`, amount: c.amount, reference: 'auto-' + id(4), circleName: c.name }); } catch (e) { console.error('auto-pay failed', e.message); } } } continue; }
      if (m.autoWarn !== key) { m.autoWarn = key; receipt(m.uid, { title: 'Auto-pay needs funds', summary: `Add ${ngn(c.amount - u.wallet)} to your balance so ${c.name} can be paid automatically.`, amount: 0, reference: 'warn-' + id(3), circleName: c.name, status: 'Action needed' }); save(); }
      continue;
    }
    try { await payFromBalance(cid, m.id, m.uid, kind); receipt(m.uid, { title: 'Auto-paid', summary: `${ngn(c.amount)} was paid automatically for ${c.name}.`, amount: c.amount, reference: 'auto-' + id(4), circleName: c.name }); }
    catch (e) { console.error('auto-pay failed', cid, m.id, e.message); }
  }
}
// Reminders: one before the deadline and one when it passes, for each member who has not paid this round.
const DUE_LEAD = c => c.round === 1 ? 6 * 3600e3 : DAY;
const lagos = t => new Date(t).toLocaleString('en-NG', { timeZone: 'Africa/Lagos', weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
function remind(c) {
  if (c.status !== 'active') return 0;
  const t = now(c), dl = deadline(c), url = (process.env.PUBLIC_URL || 'https://ajolab.onrender.com').replace(/\/$/, '') + '/?join=' + c.id; let sent = 0, changed = false;
  for (const m of c.members) {
    if (m.paid) continue;
    const u = db.users[m.uid]; if (!u) continue;
    let r = m.rem; if (!r || r.round !== c.round) { r = m.rem = { round: c.round }; changed = true; }
    let title, text;
    if (t > dl) { if (r.late) continue; r.late = r.due = true;
      if (c.round === 1) { title = 'Payment overdue'; text = `The deadline for round 1 of ${c.name} has passed. Pay ${ngn(c.amount)} now so the circle can continue.`; }
      else { title = 'Payment late'; text = `Round ${c.round} of ${c.name} was due ${lagos(dl)}. Pay ${ngn(c.amount)} by ${lagos(graceEnd(c))} to avoid a default mark.`; } }
    else if (t >= dl - DUE_LEAD(c) && !r.due) { r.due = true; title = 'Payment due soon'; text = `Round ${c.round} of ${c.name}: pay ${ngn(c.amount)} by ${lagos(dl)}.`; }
    else continue;
    u.notes.unshift({ id: 'RM-' + id(3).toUpperCase(), at: Date.now(), title, text, read: false }); u.notes.length = Math.min(u.notes.length, 200);
    notify.reminder(u, { title: title + ' · ' + c.name, summary: text, url }).catch(() => {}); sent++;
  }
  if (sent || changed) save();
  return sent;
}
async function autoTick() { for (const c of Object.values(db.circles)) { if (c.status === 'deposits' && now(c) > depositDeadline(c)) await cancelCircle(c.id, 'system').catch(e => console.error('auto cancel', e.message)); }
  reconcileWalletOut().catch(e => console.error('wallet transfers', e.message)); for (const cid of Object.keys(db.circles)) { try { await autoPay(cid); remind(get(cid)); } catch (e) { console.error('auto tick', e.message); } } proof.anchorPending().catch(() => {}); }
async function setAuto(cid, uid, on) {
  const c = get(cid), m = c.members.find(x => x.uid === uid); if (!m) throw new Error('You are not in this circle');
  m.auto = !!on; m.autoWarn = null; save(); if (m.auto) await autoPay(cid);
  return status(cid, uid);
}
const canSettle = c => c.status === 'active' && now(c) > graceEnd(c) && c.members.some(m => !m.paid);

async function requestPayment(cid, memberId, kind = 'round', internal = false) {
  const c = get(cid); const m = c.members.find(x => x.id === memberId);
  if (!m) throw new Error('member not found');
  if (kind === 'deposit') {
    if (c.status !== 'deposits') throw new Error('deposits are not open');
    if (m.deposit) throw new Error('deposit already paid');
  } else {
    if (c.status !== 'active') throw new Error('circle is not active');
    if (m.paid) throw new Error('already paid this round');
  }
  const reference = kind === 'deposit' ? `dep-${c.id}-${m.id}` : `ajo-${c.id}-r${c.round}-${m.id}`;
  db.refs[reference] = { cid, memberId, round: c.round, kind, done: false };
  if (internal) { save(); return { reference, internal: true }; }
  const r = await paga.requestPayment({ reference, amount: c.amount, payerName: m.name, payerPhone: getUser(m.uid).phone, payerEmail: getUser(m.uid).email });
  save(); return r;
}

// Called by the Paga webhook (or the mock). Safe to call twice with the same reference.
async function markPaid(reference) {
  const ref = db.refs[reference]; if (!ref) throw new Error('unknown reference');
  if (ref.done) return { duplicate: true };
  if (ref.fundCheckout) { ref.done = true; fund(ref.uid, ref.amount, 'fund-' + reference); save(); return { ok: true, funded: true }; }
  const c = get(ref.cid); const m = c.members.find(x => x.id === ref.memberId);
  if (ref.kind === 'deposit' && c.status === 'cancelled') {      // paid after the circle was cancelled: it goes to the balance
    ref.done = true; fund(m.uid, c.amount, 'late-' + reference); save(); return { ok: true, funded: true };
  }
  if (ref.kind === 'deposit') {
    ref.done = true; m.deposit = c.amount;
    const n = c.members.filter(x => x.deposit).length;
    log(c, `${m.name} paid the deposit (${n} of ${c.members.length})`);
    receipt(m.uid, { title: 'Deposit received', summary: `Your deposit for ${c.name} is held until the circle ends.`, amount: c.amount, reference, circleName: c.name });
    if (n === c.members.length) { c.status = 'active'; c.startAt = now(c); log(c, 'All deposits in. Round 1 begins, 24h to fund.'); proof.record(c, 'started', { members: c.members.length, amount: c.amount, cycleDays: c.cycleDays }); }
    save(); return { ok: true, deposits: n };
  }
  if (ref.round !== c.round || c.status !== 'active') throw new Error('payment is for an old round');
  if (m.paid) throw new Error('already paid or covered this round');
  const onTime = now(c) <= deadline(c);
  ref.done = true; m.paid = true; noteRound(m.uid, c, onTime);
  if (onTime) award(m.uid, 'ontime', PTS.ontime, c.id, 'ot-' + c.id + '-' + c.round);
  proof.record(c, 'payment', { round: c.round, seat: proof.refOf(c, m), amount: c.amount, onTime });
  const n = c.members.filter(x => x.paid).length;
  log(c, `${m.name} paid (${n} of ${c.members.length})`);
  receipt(m.uid, { title: 'Payment received', summary: `Your round ${c.round} payment to ${c.name} was received.`, amount: c.amount, reference, circleName: c.name });
  if (n === c.members.length) await runPayout(c);
  save(); return { ok: true, paid: n };
}

// Money owed to a member lands in their AjoLabs balance. They move it to their bank from the portfolio.
async function send(c, kind, to, amount, note, fee = 0) {
  if (amount <= 0) return;
  const u = getUser(to.uid); u.wallet += amount;
  log(c, `${note}: ${ngn(amount)} to ${to.name}`);
  const T = { payout: ['Payout received', `Your round ${c.round} payout from ${c.name} is in your balance.${fee ? ` A service fee of ${ngn(fee)} (1% of the pot) was taken.` : ''}`], rebate: ['Fee rebate', `A rebate of the service fees ${c.name} paid. You paid every round on time.`], hb: ['Holdback released', `A held-back part of your payout from ${c.name} is now in your balance.`], dep: ['Deposit returned', `Your deposit for ${c.name} is back in your balance.`] }[kind];
  receipt(to.uid, { title: T[0], summary: T[1], amount, reference: `${kind}-${c.id}-r${c.round}-${to.id}`, circleName: c.name, kind, ...(fee ? { fee } : {}) });
}

async function runPayout(c) {
  const N = c.members.length, to = c.members[c.round - 1];
  const pot = c.amount * N, short = Math.min(pot, c.shortfall || 0);
  const collected = pot - short;                      // only money that was really collected is charged a fee or held back
  const fee = Math.floor(collected * FEE_BPS / 10000);
  const t = tier(to.uid), owedLater = c.amount * (N - c.round);
  const hb = Math.max(0, Math.min(Math.floor(owedLater * t.pct / 100), collected - fee));
  const net = collected - fee - hb;
  const share = Math.floor(fee * POOL_SHARE / 100), reb = Math.floor(fee * REBATE_PCT / 100); c.pool += share; c.rebate = (c.rebate || 0) + reb; feeBook().kept += fee - share - reb; to.hb += hb; to.hbTotal = hb;
  log(c, `Round ${c.round} complete. Pot ${ngn(pot)}, fee ${ngn(fee)}${hb ? `, holdback ${ngn(hb)} (${t.pct}%)` : ''}${short ? `, uncovered shortfall ${ngn(short)}` : ''}.`);
  proof.record(c, 'payout', { round: c.round, seat: proof.refOf(c, to), pot, fee, holdback: hb, shortfall: short, net });
  await send(c, 'payout', to, net, 'Payout', fee);
  // holdback comes back in equal parts, one per round, for everyone who has already received
  for (const m of c.members) {
    if (m.slot >= c.round || m.hb <= 0) continue;
    const parts = N - m.slot; m.released++;
    const amt = m.released >= parts ? m.hb : Math.min(m.hb, Math.floor(m.hbTotal / parts));
    m.hb -= amt; await send(c, 'hb', m, amt, 'Holdback released');
  }
  if (c.round === N) {                                  // last round: return deposits, update trust
    for (const m of c.members) {
      if (m.deposit > 0) { const d = m.deposit; m.deposit = 0; await send(c, 'dep', m, d, 'Deposit returned'); }
      if (!m.defaulted) {
        const mu = getUser(m.uid); mu.finished++;
        award(m.uid, 'finished', PTS.finished, c.id, 'fin-' + c.id);
        if (mu.finished === 1 && c.owner && c.owner !== m.uid) award(c.owner, 'invite', PTS.invite, c.id, 'inv-' + c.id + '-' + m.uid);
      }
    }
    // fee rebate: the part of the fees set aside goes equally to members who paid every round on time; anything left over goes back to AjoLabs
    const clean = m => { const h = (db.users[m.uid].history || []).filter(x => x.cid === c.id); return !m.defaulted && h.length >= N && h.every(x => x.onTime); };
    const pot = c.rebate || 0, good = c.members.filter(clean), each = good.length ? Math.floor(pot / good.length) : 0;
    for (const m of good) await send(c, 'rebate', m, each, 'Fee rebate');
    c.rebate = 0; feeBook().kept += pot - each * good.length;
    c.status = 'completed'; log(c, 'Circle complete. Everyone has been paid.'); proof.record(c, 'completed', { rounds: N }); return;
  }
  c.round++; c.cycleStartAt = now(c); c.shortfall = 0;
  c.members.forEach(m => { m.paid = false; m.covered = false; });
  log(c, `Round ${c.round} begins. Countdown restarts: ${c.cycleDays} days.`);
}

/* ---------- cancel and leave (only before round 1 starts, so every deposit can go straight back) ---------- */
const depositDeadline = c => c.status === 'deposits' ? (c.depositsAt || (c.depositsAt = now(c))) + DEPOSIT_WINDOW : null;
const canCancel = (c, uid) => (c.status === 'filling' || c.status === 'deposits') && ((c.owner === uid && c.members.some(m => m.uid === uid)) ||
  (c.status === 'deposits' && now(c) > depositDeadline(c) && (uid === 'system' || c.members.some(m => m.uid === uid))));
async function cancelCircle(cid, uid) {
  const c = get(cid);
  if (!canCancel(c, uid)) throw new Error(c.status === 'active' ? 'A circle that has started cannot be cancelled' : 'You cannot cancel this circle yet');
  const refunds = c.members.filter(m => m.deposit > 0).map(m => ({ m, d: m.deposit }));
  c.status = 'cancelled';
  for (const { m, d } of refunds) { m.deposit = 0; await send(c, 'dep', m, d, 'Deposit refunded'); }
  log(c, `Circle cancelled. ${refunds.length ? 'Every deposit was refunded to the members balance.' : 'No deposits had been paid.'}`);
  proof.record(c, 'cancelled', { members: c.members.length, refunded: refunds.reduce((a, x) => a + x.d, 0) });
  save(); return c;
}
function leaveCircle(cid, uid) {
  const c = get(cid); if (c.status !== 'filling') throw new Error('You can only leave while the circle is still filling');
  if (c.owner === uid) throw new Error('The creator cannot leave. Cancel the circle instead');
  const i = c.members.findIndex(m => m.uid === uid); if (i < 0) throw new Error('You are not in this circle');
  const [gone] = c.members.splice(i, 1); c.members.forEach((m, k) => (m.slot = k + 1));
  log(c, `${gone.name} left the circle`); save(); return c;
}

// Anyone can run this once the deadline and grace have passed.
async function settle(cid) {
  const c = get(cid);
  if (!canSettle(c)) throw new Error('The deadline and grace period have not passed yet');
  for (const m of c.members.filter(x => !x.paid)) {
    let need = c.amount; const parts = [];
    const take = (label, have, set) => { const x = Math.min(have, need); if (x > 0) { set(have - x); need -= x; parts.push(`${ngn(x)} from ${label}`); } };
    take('holdback', m.hb, v => (m.hb = v));
    take('deposit', m.deposit, v => (m.deposit = v));
    take('the default pool', c.pool, v => (c.pool = v));
    if (need > 0) { c.shortfall += need; parts.push(`${ngn(need)} uncovered`); }
    m.paid = true; m.covered = true; m.defaulted = true; getUser(m.uid).defaults++;
    proof.record(c, 'missed', { round: c.round, seat: proof.refOf(c, m), amount: c.amount });
    receipt(m.uid, { title: 'Missed payment', summary: `You missed round ${c.round} of ${c.name}. It was covered and a default mark was added.`, circleName: c.name, status: 'Default' });
    log(c, `${m.name} missed round ${c.round}. Covered: ${parts.join(', ')}. Default mark added.`);
  }
  await runPayout(c); save();
}

// Demo helper (mock mode): jump the clock to just after the deadline and grace.
function skipTime(cid) {
  const c = get(cid); if (c.status !== 'active') throw new Error('circle is not active');
  c.shift = (c.shift || 0) + Math.max(0, graceEnd(c) - now(c) + 1000);
  log(c, 'Demo: clock moved past the deadline and grace period.'); save();
}

/* ---------- what the screens see (no phone numbers or bank details) ---------- */
function status(cid, uid) {
  const c = get(cid); const active = c.status === 'active';
  const to = active ? c.members[c.round - 1] : null, N = c.members.length;
  const pot = c.amount * c.maxMembers, fee = Math.floor(pot * FEE_BPS / 10000);
  const pct = to ? tier(to.uid).pct : 0, hb = to ? Math.floor(c.amount * (N - c.round) * pct / 100) : 0;
  const { shift, owner, chain, ...rest } = c;
  return { ...rest, proof: proof.summary(c), isOwner: owner === uid, myId: (c.members.find(m => m.uid === uid) || {}).id || null, pot, fee, pool: c.pool,
    members: c.members.map(m => ({ id: m.id, name: m.name, slot: m.slot, paid: m.paid, deposit: m.deposit, auto: !!m.auto, hb: m.hb, defaulted: m.defaulted, tierPct: tier(m.uid).pct, tierLabel: tier(m.uid).label, ajoLevel: scoreOf(getUser(m.uid)).level, you: m.uid === uid })),
    canCancel: canCancel(c, uid), depositDeadline: depositDeadline(c), deadline: active ? deadline(c) : null, graceEnd: active ? graceEnd(c) : null, now: now(c), canSettle: canSettle(c),
    receiver: to ? to.name : null, receiverHoldback: hb, receiverPct: pct, receiverNet: active ? (() => { const col = Math.max(0, pot - c.shortfall), f = Math.floor(col * FEE_BPS / 10000); return col - f - Math.max(0, Math.min(hb, col - f)); })() : null };
}

// Demo helpers (mock mode only): fill empty seats with sample members, and let them pay.
function devFill(cid) {
  const c = get(cid), B = ['Ada', 'Tunde', 'Ngozi', 'Emem', 'Bisi', 'Kemi', 'Uche', 'Efe', 'Imo']; let i = 0;
  while (c.status === 'filling') { const uid = 'bot:' + cid + ':' + i; upsertUser(uid, ''); db.users[uid].name = B[i++ % B.length]; joinCircle(cid, uid); }
}
async function devPayOthers(cid, me, exceptSlot) {
  const c = get(cid);
  for (const m of c.members) {
    if (m.uid === me || m.slot === exceptSlot) continue;
    if (c.status === 'deposits' && !m.deposit) await markPaid((await requestPayment(cid, m.id, 'deposit')).reference);
    else if (c.status === 'active' && !m.paid) await markPaid((await requestPayment(cid, m.id)).reference);
  }
}

const mine = uid => Object.values(db.circles).filter(c => c.members.some(m => m.uid === uid)).sort((a, b) => b.created - a.created).map(c => status(c.id, uid));
const preview = cid => { const c = get(cid); return { id: c.id, name: c.name, amount: c.amount, maxMembers: c.maxMembers, cycleDays: c.cycleDays, status: c.status, joined: c.members.length, goal: c.goal || null }; };

// Demo helpers (mock mode only): add pretend members and pay for them so one person can try the whole flow.
function devFill(cid) {
  const c = get(cid), B = ['Ada', 'Tunde', 'Ngozi', 'Emem', 'Bisi', 'Kemi', 'Uche', 'Efe', 'Imo']; let i = 0;
  while (c.members.length < c.maxMembers) { const uid = `bot:${cid}:${i}`; const u = upsertUser(uid, ''); u.name = B[i++ % B.length]; joinCircle(cid, uid); }
}
async function devPayOthers(cid, me, exceptId) {
  const c = get(cid);
  for (const m of [...c.members]) {
    if (m.uid === me || m.id === exceptId) continue;
    if (c.status === 'deposits' && !m.deposit) { const r = await requestPayment(cid, m.id, 'deposit'); await markPaid(r.reference); }
    else if (c.status === 'active' && !m.paid) { const r = await requestPayment(cid, m.id); await markPaid(r.reference); }
  }
}

/* ---------- Solana wallet link (devnet). Proof of ownership = a signed message, checked with Node's built-in ed25519. ---------- */
const B58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
function b58decode(s) { let n = 0n; for (const ch of s) { const i = B58.indexOf(ch); if (i < 0) throw new Error('Bad wallet address'); n = n * 58n + BigInt(i); } let h = n.toString(16); if (h.length % 2) h = '0' + h; let b = Buffer.from(h, 'hex'); for (const ch of s) { if (ch !== '1') break; b = Buffer.concat([Buffer.from([0]), b]); } return b; }
function linkWallet(uid, address, message, signatureB64) {
  const u = getUser(uid), pub = b58decode(String(address));
  if (pub.length !== 32) throw new Error('That is not a Solana address');
  const m = String(message), t = Number((m.match(/at (\d{10,})/) || [])[1]);
  if (!m.includes(address) || !m.includes('AjoLabs') || !(Math.abs(Date.now() - t) < 5 * 60000)) throw new Error('Wallet message expired. Try again.');
  const key = require('crypto').createPublicKey({ key: Buffer.concat([Buffer.from('302a300506032b6570032100', 'hex'), pub]), format: 'der', type: 'spki' });
  if (!require('crypto').verify(null, Buffer.from(m), key, Buffer.from(String(signatureB64), 'base64'))) throw new Error('Wallet signature did not match');
  const taken = Object.values(db.users).find(x => x.uid !== uid && x.sol && x.sol.address === address); if (taken) throw new Error('That wallet is linked to another account');
  u.sol = { address, at: Date.now(), network: 'devnet' };
  receipt(uid, { title: 'Wallet connected', summary: `Solana wallet ${address.slice(0, 4)}...${address.slice(-4)} (devnet) is linked to your account.`, reference: 'wal-' + id(4), kind: 'wallet' });
  save(); return pub_(u);
}
// Credit the naira balance for a verified on-chain payment. Each Solana signature can be used once.
function creditWallet(uid, signature, naira, lamports, usdc = 0) {
  const reference = 'sol-' + signature; const u = getUser(uid);
  if (db.refs[reference]) return pub(u);
  db.refs[reference] = { fund: true, done: true };
  u.wallet += naira;
  receipt(uid, { title: 'Funded from wallet', summary: `${usdc ? usdc.toFixed(2) + ' USDC' : (lamports / 1e9).toFixed(4) + ' SOL'} (devnet) from your wallet became ${ngn(naira)} in your balance at the demo rate.`, amount: naira, reference, kind: 'fund' });
  save(); return pub(u);
}
function unlinkWallet(uid) { const u = getUser(uid); u.sol = null; save(); return pub_(u); }
const pub_ = u => pub(u);
module.exports = { announce, announceStatus, announceTargets, claimTag, tagLookup, sendToTag, sendFee, SEND, burnBalances, wdFee, WD, payees, leaderboard, award, PTS, payMany, tip, tipTarget, feeStatus, claimFees, withdrawToWallet, walletSentReceipt, nowOf: now, deadline, graceEnd, remind, proofOf: cid => proof.publicChain(get(cid)), creditWallet, linkWallet, unlinkWallet, startMandate, mandateEvent, chargeDone, setAuto, autoTick, startCheckout, payoutResult, userByAccount, account, fund, payFromBalance, devFill, devPayOthers, upsertUser, profile, welcome, pub, getUser, withdraw, createCircle, joinCircle, requestPayment, markPaid, settle, cancelCircle, leaveCircle, skipTime, status, mine, preview };
