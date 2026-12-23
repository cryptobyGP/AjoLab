const assert=require('assert');process.env.PAGA_MODE='mock';
const c=require('./circle');
const a=c.upsertUser('b1','a@b.c'), b=c.upsertUser('b2','b@b.c'); a.wallet=5000; b.wallet=0;
assert.throws(()=>c.burnBalances('no'),/BURN/); assert.strictEqual(a.wallet,5000);
const r=c.burnBalances('BURN'); assert.strictEqual(a.wallet,0); assert(r.total>=5000);
console.log('burn ok');process.exit(0);
