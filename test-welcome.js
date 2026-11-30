// Welcome email: sent once, after the account number exists, with logo, number and Account ID.
process.env.PAGA_MODE = 'mock'; process.env.DB_FILE = './test-welcome.json'; process.env.SOL_ANCHOR = 'off';
require('fs').rmSync('./test-welcome.json', { force: true });
const assert = require('assert'); const notify = require('./notify'); const sent = [];
const real = notify.welcome; notify.welcome = async (u, acc) => { sent.push({ u: { ...u }, acc }); return true; };
const circle = require('./circle');
(async () => {
  circle.upsertUser('did:privy:abc123', 'new@x.com');
  await circle.welcome('did:privy:abc123'); assert.equal(sent.length, 0, 'no name yet, no email');
  circle.profile('did:privy:abc123', { name: 'Ada Obi', phone: '08000000000' });
  await circle.welcome('did:privy:abc123'); assert.equal(sent.length, 1, 'welcome sent');
  assert.ok(sent[0].acc.number, 'has account number');
  await circle.welcome('did:privy:abc123'); await circle.account('did:privy:abc123'); assert.equal(sent.length, 1, 'only once');
  notify.welcome = real;   // real template: no provider configured, so it must skip quietly
  assert.equal(await real({ uid: 'x', email: 'a@b.com', name: 'A' }, { number: '1' }), false);
  require('fs').rmSync('./test-welcome.json', { force: true });
  console.log('WELCOME EMAIL OK');
})().catch(e => { console.error(e); process.exit(1); });
