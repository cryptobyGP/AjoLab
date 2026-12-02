// Team updates: safe links only, real pictures only, newest first, delete works.
process.env.DB_FILE = './test-feed.json'; process.env.PAGA_MODE = 'mock';
const fs = require('fs'); fs.rmSync('./test-feed.json', { force: true });
const assert = require('assert'); const feed = require('./feed');
const jpg = 'data:image/jpeg;base64,' + Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(100)]).toString('base64');
(async () => {
  const bad = async (b, re) => { let err; try { await feed.add('u', b); } catch (e) { err = e.message; } assert.ok(err && re.test(err), 'should refuse: ' + JSON.stringify(b).slice(0, 60) + ' got ' + err); };
  await bad({ text: '' }, /Write something/);
  await bad({ text: 'x'.repeat(501) }, /under 500/);
  for (const l of ['http://x.com/a/status/1', 'https://x.com.evil.com/a/status/1', 'https://evil.com/x.com/a/status/1', 'javascript:alert(1)', 'https://user:pw@x.com/a/status/1', 'https://x.com', 'not a link', 'https://x.com:8443/a/status/1'])
    await bad({ text: 'hi', link: l }, /link|valid/i);
  await bad({ text: 'hi', image: 'data:text/html;base64,PGI+' }, /JPG, PNG/);
  await bad({ text: 'hi', image: 'data:image/png;base64,' + Buffer.from('not a png').toString('base64') }, /real picture/);
  await bad({ text: 'hi', image: 'data:image/jpeg;base64,' + Buffer.alloc(200 * 1024, 1).toString('base64') }, /too big/);
  const a = await feed.add('did:privy:abc', { text: 'First', link: 'https://twitter.com/AjoLabsHQ/status/123?s=20&t=track' });
  assert.equal(a.link, 'https://x.com/AjoLabsHQ/status/123', 'tracking stripped, host normalised');
  const b = await feed.add('did:privy:abc', { text: 'Second with picture', image: jpg });
  assert.ok(b.image && b.image.startsWith('/feed-img/'));
  const im = await feed.image(b.id); assert.equal(im.mime, 'image/jpeg'); assert.ok(im.buf.length > 50);
  assert.equal(feed.list()[0].id, b.id, 'newest first'); assert.equal(feed.list().length, 2);
  assert.ok(!JSON.stringify(require('./store').db).includes('/9j/'), 'picture data is not stored in the main db');
  await feed.remove(a.id); assert.equal(feed.list().length, 1);
  await feed.remove(b.id); assert.equal(await feed.image(b.id), null, 'picture removed too'); assert.equal(feed.list().length, 0);
  for (let i = 0; i < 35; i++) await feed.add('u', { text: 'p' + i }); assert.equal(require('./store').db.meta.posts.length, 30, 'capped at 30');
  fs.rmSync('./test-feed.json', { force: true }); for (const f of fs.readdirSync('.')) if (f.startsWith('test-feed.json.blob')) fs.rmSync(f);
  console.log('TEAM UPDATES OK');
})().catch(e => { console.error(e); process.exit(1); });
