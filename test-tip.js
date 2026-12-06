// Owner tips a user from their own balance, by Account ID.
process.env.PAGA_MODE = 'mock'; process.env.DB_FILE = require('os').tmpdir() + '/ajo-tip-' + Date.now() + '.json';
const assert = require('assert'), circle = require('./circle');
const fail = (fn, re) => { let e; try { fn(); } catch (x) { e = x.message; } assert.ok(e && re.test(e), 'expected ' + re + ' got ' + e); };
const owner = circle.upsertUser('did:privy:owner', 'o@x.com'); owner.name = 'Owner'; owner.wallet = 10000;
const ada = circle.upsertUser('did:privy:ada', 'ada@x.com'); ada.name = 'Ada';
circle.upsertUser('bot:x', '');
assert.match(owner.aid, /^[1-9]\d{7}$/); assert.match(ada.aid, /^[1-9]\d{7}$/); assert.notEqual(owner.aid, ada.aid); assert.equal(circle.pub(ada).aid, ada.aid);
const old = require('./store').db.users['did:privy:old'] = { uid: 'did:privy:old', email: '', name: 'Old', wallet: 0, notes: [], receipts: [] };   // a user saved before Account IDs existed
assert.match(circle.tipTarget('did:privy:owner', 'old').uid, /old/); assert.equal(circle.tipTarget('did:privy:owner', old.aid).name, 'Old');

// look up by Account ID, with or without the did:privy: prefix; email is masked
assert.equal(circle.tipTarget('did:privy:owner', ada.aid).name, 'Ada'); assert.equal(circle.tipTarget('did:privy:owner', 'did:privy:ada').name, 'Ada');
assert.equal(circle.tipTarget('did:privy:owner', 'ada').uid, 'did:privy:ada');
assert.equal(circle.tipTarget('did:privy:owner', 'did:privy:ada').email, 'a***@x.com');
fail(() => circle.tipTarget('did:privy:owner', 'nobody'), /No user/);
fail(() => circle.tipTarget('did:privy:owner', ''), /No user/);
fail(() => circle.tipTarget('did:privy:owner', 'bot:x'), /No user/);
fail(() => circle.tipTarget('did:privy:owner', 'did:privy:owner'), /yourself/);
// guards: nothing moves
fail(() => circle.tip('did:privy:owner', 'ada', 50, '', 'k0'), /Minimum/);
fail(() => circle.tip('did:privy:owner', 'ada', 99999, '', 'k0'), /Not enough/);
fail(() => circle.tip('did:privy:owner', 'ada', 'abc', '', 'k0'), /Minimum/);
assert.equal(owner.wallet, 10000); assert.equal(ada.wallet, 0);
// a tip: both balances change, both get a receipt
const r = circle.tip('did:privy:owner', 'ada', 2500, 'Thanks for testing', 'k1');
assert.equal(owner.wallet, 7500); assert.equal(ada.wallet, 2500); assert.equal(r.me.wallet, 7500);
assert.equal(owner.receipts[0].title, 'Tip sent'); assert.equal(ada.receipts[0].title, 'Tip received');
assert.match(ada.receipts[0].summary, /2,500/); assert.match(ada.receipts[0].summary, /Thanks for testing/);
assert.equal(ada.notes[0].read, false);
// the same tap twice only counts once
const d = circle.tip('did:privy:owner', 'ada', 2500, 'Thanks for testing', 'k1');
assert.ok(d.duplicate); assert.equal(owner.wallet, 7500); assert.equal(ada.wallet, 2500); assert.equal(ada.receipts.length, 1);
// total money is unchanged, and the whole balance can be tipped
circle.tip('did:privy:owner', 'ada', 7500, '', 'k2'); assert.equal(owner.wallet, 0); assert.equal(ada.wallet, 10000);
fail(() => circle.tip('did:privy:owner', 'ada', 100, '', 'k3'), /Not enough/);

// Pay many (payroll): by Account ID or email, checked first, all or nothing
const bob = circle.upsertUser('did:privy:bob', 'Bob@X.com'); bob.name = 'Bob'; const cy = circle.upsertUser('did:privy:cy', 'cy@x.com'); cy.name = 'Cy';
owner.wallet = 10000; ada.wallet = 0; const before = owner.wallet;
assert.equal(circle.tipTarget('did:privy:owner', 'bob@x.com').name, 'Bob');                    // email works, any capital letters
let p = circle.payMany('did:privy:owner', [{ to: bob.aid, amount: 1000 }, { to: 'cy@x.com', amount: 2000 }, { to: 'ada', amount: 500 }], 'Dec pay', 'p1', true);
assert.ok(p.ok && p.total === 3500 && p.rows[1].name === 'Cy'); assert.equal(owner.wallet, before);   // preview moves nothing
p = circle.payMany('did:privy:owner', [{ to: bob.aid, amount: 1000 }, { to: 'nobody', amount: 500 }, { to: bob.aid, amount: 100 }, { to: cy.aid, amount: 50 }], '', 'p2');
assert.ok(!p.ok && p.rows[1].error && /twice/.test(p.rows[2].error) && /Minimum/.test(p.rows[3].error)); assert.equal(owner.wallet, before); assert.equal(bob.wallet, 0);   // one bad row: nothing moves
p = circle.payMany('did:privy:owner', [{ to: bob.aid, amount: 6000 }, { to: cy.aid, amount: 6000 }], '', 'p3');
assert.ok(!p.ok && /more than your balance/.test(p.error)); assert.equal(owner.wallet, before);
fail(() => circle.payMany('did:privy:owner', [], '', 'p4'), /at least one/);
p = circle.payMany('did:privy:owner', [{ to: bob.aid, amount: 1000 }, { to: 'cy@x.com', amount: 2000 }], 'Dec pay', 'p5');
assert.ok(p.ok); assert.equal(owner.wallet, before - 3000); assert.equal(bob.wallet, 1000); assert.equal(cy.wallet, 2000); assert.equal(p.me.wallet, before - 3000);
assert.match(bob.receipts[0].summary, /Dec pay/);
p = circle.payMany('did:privy:owner', [{ to: bob.aid, amount: 1000 }, { to: 'cy@x.com', amount: 2000 }], 'Dec pay', 'p5');   // same confirm twice
assert.ok(p.duplicate); assert.equal(owner.wallet, before - 3000); assert.equal(bob.wallet, 1000);
// the server only lets owners in: the route sits inside the admin block
const src = require('fs').readFileSync('./server.js', 'utf8'); const i = Math.max(src.indexOf("p === '/api/admin/tip'"), src.indexOf("p === '/api/admin/pay'")), a = src.indexOf("if (!admin.isAdmin(uid))"), b = src.indexOf("if (m === 'GET' && p === '/api/chat')");
assert.ok(a > 0 && i > a && i < b, 'tip route must be after the admin check');
console.log('TIP OK'); process.exit(0);
