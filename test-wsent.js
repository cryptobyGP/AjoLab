const assert=require('assert');
process.env.PAGA_MODE='mock';
const sol=require('./sol');
const circle=require('./circle');
(async()=>{
  const u=circle.upsertUser('wsent1','ws@example.com');
  u.sol={address:'UserWallet1111111111111111111111111111111111'};
  const sig='5'.repeat(88), mint=sol.config().usdcMint;
  const tx={transaction:{message:{accountKeys:[{pubkey:u.sol.address},{pubkey:'Dest'}],instructions:[]}},meta:{err:null,fee:5000,preBalances:[1e9,0],postBalances:[1e9,0],
    preTokenBalances:[{accountIndex:2,mint,owner:u.sol.address,uiTokenAmount:{amount:'5000000'}}],postTokenBalances:[{accountIndex:2,mint,owner:u.sol.address,uiTokenAmount:{amount:'3000000'}},{accountIndex:3,mint,owner:'Friend1111111111111111111111111111111111111',uiTokenAmount:{amount:'2000000'}}]}};
  const orig=sol.rpc; sol.rpc=async()=>tx;
  const before=(circle.getUser('wsent1').receipts||[]).length;
  await circle.walletSentReceipt('wsent1',sig); await circle.walletSentReceipt('wsent1',sig);
  const r=circle.getUser('wsent1').receipts; assert.strictEqual(r.length,before+1,'one receipt, not two');
  assert.ok(/2\.00 USDC/.test(r[0].summary),r[0].summary);
  tx.transaction.message.accountKeys[0]={pubkey:'SomeoneElse'};
  await assert.rejects(()=>circle.walletSentReceipt('wsent1','6'.repeat(88)),/not sent from your wallet/);
  console.log('wallet sent receipt ok'); process.exit(0);
})().catch(e=>{console.error(e);process.exit(1)});
