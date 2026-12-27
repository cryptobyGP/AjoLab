const assert=require('assert');process.env.PAGA_MODE='mock';
const c=require('./circle');
(async()=>{
const U=[1,2,3].map(i=>{const u=c.upsertUser('k'+i,'k'+i+'@x.y');u.name='K'+i;u.wallet=10000;return u;});
// cancel while filling: only creator
let ci=c.createCircle({name:'t',amount:1000,maxMembers:3,cycleDays:7},'k1');
c.joinCircle(ci.id,'k2');
await assert.rejects(()=>c.cancelCircle(ci.id,'k2'),/cannot cancel/);
c.leaveCircle(ci.id,'k2'); assert.strictEqual(ci.members.length,1);
c.joinCircle(ci.id,'k2'); c.joinCircle(ci.id,'k3');
assert.strictEqual(ci.status,'deposits');
// two pay deposit, one stalls
const pay=async(uid)=>{const m=ci.members.find(x=>x.uid===uid);return c.payFromBalance(ci.id,m.id,uid,'deposit');};
await pay('k1'); await pay('k2');
assert.strictEqual(U[0].wallet,9000);
// member can't cancel before 48h; creator can
await assert.rejects(()=>c.cancelCircle(ci.id,'k3'),/cannot cancel/);
// double tap: only one charge
await Promise.all([pay('k3'),pay('k3')].map(p=>p.catch(()=>{})));
assert.strictEqual(U[2].wallet,9000,'double tap charged once');
// new circle, member cancels after window
let c2=c.createCircle({name:'u',amount:1000,maxMembers:3,cycleDays:7},'k1'); c.joinCircle(c2.id,'k2'); c.joinCircle(c2.id,'k3');
const p2=async uid=>c.payFromBalance(c2.id,c2.members.find(x=>x.uid===uid).id,uid,'deposit');
await p2('k1'); const w=U[0].wallet;
c2.depositsAt-=3*86400000;
await c.cancelCircle(c2.id,'k3');
assert.strictEqual(c2.status,'cancelled'); assert.strictEqual(U[0].wallet,w+1000);
// shortfall: nobody paid, nothing collected -> no fee, no holdback, no payout
let c3=c.createCircle({name:'v',amount:1000,maxMembers:3,cycleDays:7},'k1'); c3.status='active'; c3.startAt=Date.now()-5*86400000;
for(const [i,u] of ['k2','k3'].entries()) c3.members.push({id:'m'+i,uid:u,name:'K',slot:i+2,paid:false,covered:false,defaulted:false,deposit:0,hb:0,hbTotal:0,released:0});
c3.members[0].paid=false; const w3=U[0].wallet, pool0=c3.pool;
await c.settle(c3.id);
assert.strictEqual(U[0].wallet,w3,'no phantom payout'); assert.strictEqual(c3.members[0].hb,0,'no phantom holdback'); assert.strictEqual(c3.pool,pool0,'no phantom pool');
console.log('cancel ok');process.exit(0);
})().catch(e=>{console.error(e);process.exit(1)});
