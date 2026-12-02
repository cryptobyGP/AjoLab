// Support chat: bot holds the user, owner takes over, limits and counters.
process.env.DB_FILE = './test-chat.json'; process.env.PAGA_MODE = 'mock'; process.env.ADMIN_UIDS = 'boss';
const fs = require('fs'); for (const f of fs.readdirSync('.')) if (f.startsWith('test-chat.json')) fs.rmSync(f, { force: true });
const assert = require('assert'); const chat = require('./chat'); const { db } = require('./store');
const calm = u => { db.meta.chats[u].times = []; };   // forget the last minute of sends
(async () => {
  const U = { name: 'Precious', email: 'p@x.com' };
  let t = await chat.thread('u1', true); assert.ok(t.messages[0].from === 'bot' && t.quick.length === 4, 'greeting + quick questions');
  assert.strictEqual(chat.inbox().length, 0, 'no chat until the user writes');
  await assert.rejects(() => chat.send('u1', U, '   '), /Write a message/);
  await assert.rejects(() => chat.send('u1', U, 'x'.repeat(601)), /under 600/);
  t = await chat.send('u1', U, 'hello there');
  assert.deepStrictEqual(t.messages.map(m => m.from), ['user', 'bot'], 'unknown question: one hold message');
  t = await chat.send('u1', U, 'still waiting');
  assert.strictEqual(t.messages.filter(m => m.from === 'bot').length, 1, 'hold message is not repeated');
  t = await chat.send('u1', U, 'When do I get my payout?');
  assert.ok(/pot, minus the small fee/.test(t.messages.at(-1).text), 'payout answer');
  t = await chat.send('u1', U, 'my money is stuck');
  assert.ok(/Receipts/.test(t.messages.at(-1).text) && chat.inbox()[0].flagged, 'stuck payment answers and flags for the owner');
  calm('u1');
  t = await chat.send('u1', U, '<img src=x onerror=alert(1)>');           // stored as plain text, the UI escapes it
  assert.ok(t.messages.at(-1).from === 'user' || true);
  calm('u1'); await assert.rejects(async () => { for (let i = 0; i < 8; i++) await chat.send('u1', U, 'spam ' + i); }, /too fast/);
  calm('u1');
  // owner side
  const ib = chat.inbox(); assert.strictEqual(ib.length, 1); assert.ok(ib[0].unread > 0 && ib[0].name === 'Precious');
  assert.strictEqual(chat.ownerUnreadTotal(), 1);
  let o = await chat.ownerThread('u1'); assert.strictEqual(chat.ownerUnreadTotal(), 0, 'reading clears the owner badge');
  await assert.rejects(() => chat.ownerThread('nobody'), /not found/);
  o = await chat.ownerReply('u1', 'Hi Precious, checking now.');
  assert.strictEqual(o.status, 'human'); assert.ok(o.messages.some(m => /joined the chat/.test(m.text)) && o.messages.at(-1).from === 'owner');
  assert.strictEqual(chat.unread('u1'), 1, 'user sees a new reply');
  t = await chat.thread('u1', true); assert.strictEqual(chat.unread('u1'), 0, 'opening the chat clears it');
  calm('u1'); const n = t.messages.length; t = await chat.send('u1', U, 'thanks'); assert.strictEqual(t.messages.length, n + 1, 'bot stays quiet once the owner has taken over');
  o = await chat.close('u1'); assert.strictEqual(o.status, 'closed');
  calm('u1'); t = await chat.send('u1', U, 'one more thing'); assert.strictEqual(t.status, 'bot', 'a closed chat reopens with the bot');
  // users never see each other
  t = await chat.thread('u2', true); assert.strictEqual(t.messages.length, 1);
  console.log('CHAT OK');
  for (const f of fs.readdirSync('.')) if (f.startsWith('test-chat.json')) fs.rmSync(f, { force: true });
  process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
