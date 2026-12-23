const assert=require('assert');process.env.PAGA_MODE='mock';
const circle=require('./circle');
const u=circle.upsertUser('e1','a@b.c');
const A='9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin';
assert.strictEqual(circle.profile('e1',{embAddr:A}).emb.address,A);
assert.strictEqual(u.sol,undefined);
assert.throws(()=>circle.profile('e1',{embAddr:'nope'}),/Bad wallet/);
assert.strictEqual(circle.profile('e1',{name:'Ada'}).emb.address,A);
console.log('emb ok');process.exit(0);
