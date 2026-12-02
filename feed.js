// Team updates: short posts the owner writes in the dashboard. Users see them on Portfolio, with a button to the X post.
const { db, save, id, putBlob, getBlob, delBlob } = require('./store');
const MAX_POSTS = 30, MAX_TEXT = 500, MAX_IMG = 180 * 1024;
const HOSTS = new Set(['x.com', 'www.x.com', 'twitter.com', 'www.twitter.com', 'mobile.twitter.com']);

const posts = () => (db.meta = db.meta || {}, db.meta.posts = db.meta.posts || []);

// Only a real https link on x.com / twitter.com is allowed. Exact host match, so x.com.evil.com is refused.
function cleanLink(v) {
  const s = String(v || '').trim(); if (!s) return '';
  let u; try { u = new URL(s); } catch { throw new Error('That is not a valid link'); }
  if (u.protocol !== 'https:' || !HOSTS.has(u.hostname.toLowerCase()) || u.username || u.password || u.port) throw new Error('The link must be an https link to x.com or twitter.com');
  if (u.pathname.length < 2) throw new Error('Paste the link to the post, not just x.com');
  return 'https://x.com' + u.pathname + (/^\/\w+\/status\/\d+/.test(u.pathname) ? '' : u.search);   // drops tracking, keeps the post path
}
const MAGIC = { 'image/jpeg': b => b[0] === 0xff && b[1] === 0xd8, 'image/png': b => b.slice(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47])), 'image/webp': b => b.slice(0, 4).toString() === 'RIFF' && b.slice(8, 12).toString() === 'WEBP' };
function cleanImage(v) {
  if (!v) return null;
  const m = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(String(v)); if (!m) throw new Error('Use a JPG, PNG or WebP picture');
  const buf = Buffer.from(m[2], 'base64'); if (buf.length > MAX_IMG) throw new Error('Picture is too big (max 180 KB)');
  if (!MAGIC[m[1]](buf)) throw new Error('That file is not a real picture');
  return { mime: m[1], data: String(v) };
}

const pub = p => ({ id: p.id, text: p.text, link: p.link || null, image: p.img ? '/feed-img/' + p.id : null, at: p.at });
const list = () => posts().slice(0, 20).map(pub);

async function add(uid, b) {
  const text = String(b.text || '').trim().replace(/\r/g, '');
  if (!text) throw new Error('Write something first');
  if (text.length > MAX_TEXT) throw new Error('Keep it under ' + MAX_TEXT + ' characters');
  const link = cleanLink(b.link), img = cleanImage(b.image);
  const p = { id: id(5), text, link, img: !!img, at: Date.now(), by: String(uid).replace(/^did:privy:/, '') };
  if (img) await putBlob(p.id, img.data);
  posts().unshift(p);
  for (const old of posts().splice(MAX_POSTS)) if (old.img) delBlob(old.id);
  save(); return pub(p);
}
async function remove(pid) {
  const a = posts(), i = a.findIndex(p => p.id === String(pid)); if (i < 0) throw new Error('Post not found');
  const [p] = a.splice(i, 1); if (p.img) await delBlob(p.id); save(); return { deleted: 1 };
}
async function image(pid) {
  const p = posts().find(x => x.id === String(pid)); if (!p || !p.img) return null;
  const v = await getBlob(p.id); const m = v && /^data:(image\/[a-z]+);base64,(.+)$/.exec(v); return m ? { mime: m[1], buf: Buffer.from(m[2], 'base64') } : null;
}
module.exports = { list, add, remove, image, cleanLink };
