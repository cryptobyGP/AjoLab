const assert=require('assert');process.env.PAGA_MODE='mock';process.env.RESEND_API_KEY='x';
const calls=[];const _f=global.fetch;global.fetch=async(u,o)=>{calls.push(JSON.parse(o.body));return {ok:true,status:200,text:async()=>'{"id":"1"}'}};
const c=require('./circle');
const a=c.upsertUser('x1','owner@x.com');c.upsertUser('x2','ada@x.com').name='Ada Obi';c.upsertUser('x3','demo:foo');c.upsertUser('x4','ADA@x.com');c.upsertUser('bot:1','bot@x.com');c.upsertUser('x6','not-an-email');
assert.deepStrictEqual(c.announceTargets('k1').map(u=>u.uid).sort(),['x1','x2']);   // demo, bot, bad email and duplicate skipped
assert.throws(()=>c.announce('x1',{subject:'Hi',body:'Short'}),/subject and a message/);
assert.throws(()=>c.announce('x1',{subject:'Hi',body:'Long enough body here',key:'k1'}),/Type SEND/);
(async()=>{
  const t=c.announce('x1',{subject:'Merry Xmas',body:'Hello there friends\n\nSecond paragraph',test:true});assert.strictEqual(t.to,'owner@x.com');
  await new Promise(r=>setTimeout(r,1500));assert(calls[0].subject.startsWith('[Test]'));
  const r=c.announce('x1',{subject:'Merry Xmas',body:'Hello there friends',key:'k1',confirm:'SEND'});assert.strictEqual(r.total,2);
  for(let i=0;i<40&&!c.announceStatus().done;i++)await new Promise(z=>setTimeout(z,500));
  assert.strictEqual(c.announceStatus().sent,2);assert(calls.some(x=>x.html&&x.html.includes('Hi Ada')));
  assert.strictEqual(c.announce('x1',{subject:'Merry Xmas',body:'Hello there friends',key:'k1',confirm:'SEND'}).total,0);   // second run sends nothing
  console.log('announce ok');process.exit(0);})();
