// Points: +10 on-time payment, +100 finished circle, +50 invite bonus (first circle of a member, capped). Run: node test-points.js
process.env.PAGA_MODE = 'mock'; process.env.DB_FILE = require('os').tmpdir() + '/ajo-pts-' + Date.now() + '.json'; process.env.SOL_ANCHOR = 'off';
const assert = require('assert'), circle = require('./circle');
const names = ['Emem Offiong', 'Tunde', 'Amina'];
names.forEach((n, i) => { circle.upsertUser('p' + i, n + '@x.com'); circle.profile('p' + i, { name: n, phone: '0800000' + i, bank: { code: '058', name: 'GTBank', account: '01234567' + i + '0' } }); });
const pay = async (c, m, kind) => circle.markPaid((await circle.requestPayment(c.id, m.id, kind)).reference);
(async () => {
  assert.equal(circle.pub(circle.getUser('p0')).points.total, 0);
  let c = circle.createCircle({ name: 'P', amount: 5000, maxMembers: 3, cycleDays: 7 }, 'p0');
  circle.joinCircle(c.id, 'p1'); circle.joinCircle(c.id, 'p2'); c = circle.status(c.id);
  for (const m of c.members) await pay(c, m, 'deposit');
  assert.equal(circle.getUser('p1').points, undefined, 'deposits earn nothing');
  for (let r = 1; r <= 3; r++) { c = circle.status(c.id); for (const m of c.members) await pay(c, m); }
  c = circle.status(c.id); assert.equal(c.status, 'completed');
  // everyone: 3 on-time payments (30) + 100 finished. Creator also gets +50 for each of 2 members' first finished circle.
  assert.equal(circle.getUser('p1').points.total, 130); assert.equal(circle.getUser('p2').points.total, 130);
  assert.equal(circle.getUser('p0').points.total, 130 + 100, 'creator bonus 2 x 50');
  // the same event never counts twice
  assert.equal(circle.award('p1', 'ontime', 10, c.id, 'ot-' + c.id + '-1'), 0); assert.equal(circle.getUser('p1').points.total, 130);
  // invite bonus cap
  const u = circle.getUser('p0'); let n = 0; while (circle.award('p0', 'invite', 50, 'x', 'k' + n++)) { if (n > 50) break; }
  assert.equal(u.points.log.filter(e => e.kind === 'invite').reduce((a, e) => a + e.amt, 0), 500);
  // leaderboard: names shortened, ranked, "you" marked, zero-point users left out
  circle.upsertUser('p9', 'z@x.com'); circle.profile('p9', { name: 'Zero', phone: '1', bank: null });
  const lb = circle.leaderboard('p1');
  assert.equal(lb.rows[0].name, 'Emem O.'); assert.equal(lb.rows[0].rank, 1); assert.ok(!lb.rows.some(r => r.name === 'Zero'));
  assert.ok(lb.rows.find(r => r.you).name === 'Tunde'); assert.equal(lb.me.points, 130); assert.ok(lb.me.rank >= 2);
  assert.equal(circle.leaderboard('p9').me.rank, null);
  assert.ok(!JSON.stringify(lb).includes('@'), 'no emails on the board');
  console.log('points ok');
})().catch(e => { console.error(e); process.exit(1); });
