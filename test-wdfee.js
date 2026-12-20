// Bank transfer fee: 0.5% (min 30, max 200) taken from the amount; first transfer each month free; failed transfer gives both back. Run: node test-wdfee.js
process.env.PAGA_MODE = 'mock'; process.env.DB_FILE = require('os').tmpdir() + '/ajo-wd-' + Date.now() + '.json'; process.env.SOL_ANCHOR = 'off';
const assert = require('assert'), circle = require('./circle');
(async () => {
  assert.equal(circle.wdFee(100), 30); assert.equal(circle.wdFee(5000), 30); assert.equal(circle.wdFee(10000), 50); assert.equal(circle.wdFee(100000), 200); assert.equal(circle.wdFee(1000000), 200);
  circle.upsertUser('w1', 'w1@x.com'); circle.profile('w1', { name: 'Wale A', phone: '0800000001', bank: { code: '058', name: 'GTBank', account: '0123456789' } });
  const u = circle.getUser('w1'); u.wallet = 50000;
  assert.equal(circle.pub(u).wd.free, true);
  let m = await circle.withdraw('w1', 10000);                       // first of the month: free
  assert.equal(m.wallet, 40000); assert.equal(circle.feeStatus().kept, 0); assert.equal(circle.pub(u).wd.free, false);
  assert.ok(/free/i.test(u.receipts[0].summary) && /\u20a610,000/.test(u.receipts[0].summary.replace(/,/g, ',')), u.receipts[0].summary);
  m = await circle.withdraw('w1', 10000);                           // second: fee 50 taken from the amount
  assert.equal(m.wallet, 30000); assert.equal(circle.feeStatus().kept, 50);
  assert.ok(/9,950/.test(u.receipts[0].summary) && /fee of .*50/.test(u.receipts[0].summary), u.receipts[0].summary);
  // Paga reports the transfer failed later: money, fee and the free one come back
  const ref = Object.keys(require('./store').db.refs).filter(k => k.startsWith('wd-')).pop();
  circle.payoutResult(ref, 1); assert.equal(circle.getUser('w1').wallet, 40000); assert.equal(circle.feeStatus().kept, 0);
  console.log('wdfee ok');
})().catch(e => { console.error(e); process.exit(1); });
