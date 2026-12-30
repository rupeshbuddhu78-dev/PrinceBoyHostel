'use strict';
// Hostel manager server. Data is kept in MongoDB and uploaded documents in Cloudinary
// (in MongoDB too, as long as Cloudinary is not set up).
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { MongoClient } = require('mongodb');

const PORT = Number(process.env.PORT) || 3000;
// The password can be kept apart in MONGODB_PASSWORD: it then replaces YOUR_PASSWORD in the
// address and may hold any character.
const DB_PASSWORD = (process.env.MONGODB_PASSWORD || '').trim();
const URI = (process.env.MONGODB_URI || '').trim().replace('YOUR_PASSWORD', () => encodeURIComponent(DB_PASSWORD) || 'YOUR_PASSWORD');
const DB_NAME = process.env.DB_NAME || 'princeboyhostel';
const ON_RENDER = !!process.env.RENDER; // Render sets this by itself
const TRUST_PROXY = ON_RENDER || process.env.TRUST_PROXY === '1';
const PUBLIC = path.join(__dirname, 'public');
const MAX_FILE = 5 * 1024 * 1024;
const MAX_BODY = 45 * 1024 * 1024;
const env = (k) => (process.env[k] || '').trim();
const CLOUD = { name: env('CLOUDINARY_CLOUD_NAME'), key: env('CLOUDINARY_API_KEY'), secret: env('CLOUDINARY_API_SECRET') };
const CLOUD_ON = !!(CLOUD.name || CLOUD.key || CLOUD.secret);
const SESSION_DAYS = 14;

/* ---------- database ---------- */
// Every record has a number as its _id. A fee (charge) holds its own payments, so
// taking a payment is one atomic update. A charge's _id is made from student and month.
let db, connecting;
const col = (n) => db.collection(n);
async function connect() {
  if (!URI) throw new Bad('Database is not set up: add MONGODB_URI in the hosting settings', 503);
  if (URI.includes('YOUR_PASSWORD')) throw new Bad('Database password is missing: add MONGODB_PASSWORD in the hosting settings', 503);
  connecting ??= (async () => {
    const client = new MongoClient(URI, { serverSelectionTimeoutMS: 10000 });
    try {
      await client.connect();
      const d = client.db(DB_NAME);
      await d.collection('sessions').createIndex({ expires: 1 }, { expireAfterSeconds: 0 });
      await d.collection('charges').createIndex({ student_id: 1 });
      await d.collection('documents').createIndex({ student_id: 1 });
      const first = { hostel: 'My Hostel', due_day: 5, join_token: newToken(9) };
      for (const [k, value] of Object.entries(first)) await upsertNew(d.collection('settings'), k, { value });
      db = d; console.log('Connected to MongoDB');
    } catch (e) { client.close().catch(() => {}); throw e; }
  })();
  try { await connecting; } catch (e) {
    connecting = null; console.error('MongoDB connection failed:', e.message);
    throw new Bad('Could not connect to the database. Check MONGODB_URI and Network Access in MongoDB Atlas', 503);
  }
}
// Creates a record only if its _id is free. Says whether it was created.
async function upsertNew(c, _id, row) {
  try { return (await c.updateOne({ _id }, { $setOnInsert: row }, { upsert: true })).upsertedCount === 1; } catch (e) { if (e.code === 11000) return false; throw e; }
}
const nextId = async (name) => (await col('counters').findOneAndUpdate({ _id: name }, { $inc: { n: 1 } }, { upsert: true, returnDocument: 'after' })).n;
const all = async (name, filter = {}, projection) => (await col(name).find(filter, projection ? { projection } : {}).toArray()).map(({ _id, ...r }) => ({ id: _id, ...r }));
const one = async (name, id) => { const r = await col(name).findOne({ _id: Number(id) || 0 }); if (!r) return null; const { _id, ...x } = r; return { id: _id, ...x }; };
async function insert(name, row) { const _id = await nextId(name); await col(name).insertOne({ _id, ...row }); return _id; }
const update = async (name, id, row) => (await col(name).updateOne({ _id: Number(id) }, { $set: row })).matchedCount;
const remove = (name, id) => col(name).deleteOne({ _id: Number(id) });
const setting = async (k) => (await col('settings').findOne({ _id: k }))?.value;
const setSetting = (k, value) => col('settings').updateOne({ _id: k }, { $set: { value } }, { upsert: true });
const newToken = (n = 32) => crypto.randomBytes(n).toString('base64url');
const byName = (a, b) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base' });

/* ---------- helpers ---------- */
class Bad extends Error { constructor(msg, status = 400) { super(msg); this.status = status; } }
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
const thisMonth = () => today().slice(0, 7);
const addMonth = (m, n = 1) => { const [y, mo] = m.split('-').map(Number); const t = y * 12 + mo - 1 + n; return `${Math.floor(t / 12)}-${String(t % 12 + 1).padStart(2, '0')}`; };
const isMonth = (v) => /^20\d\d-(0[1-9]|1[0-2])$/.test(v);
const isDate = (v) => /^\d{4}-\d\d-\d\d$/.test(v) && !Number.isNaN(Date.parse(v)) && new Date(v).toISOString().slice(0, 10) === v;
const text = (v, max = 120) => String(v ?? '').trim().slice(0, max);
const need = (v, label, max) => { const t = text(v, max); if (!t) throw new Bad(`${label} is required`); return t; };
const money = (v, label) => { const n = Number(v === '' || v == null ? 0 : v); if (!Number.isInteger(n) || n < 0 || n > 1e7) throw new Bad(`${label} is not valid (use whole rupees)`); return n; };
const phone = (v, label, required) => {
  let d = String(v ?? '').replace(/\D/g, '');
  if (d.length === 12 && d.startsWith('91')) d = d.slice(2);
  if (d.length === 11 && d.startsWith('0')) d = d.slice(1);
  if (!d && !required) return '';
  if (!/^[6-9]\d{9}$/.test(d)) throw new Bad(`${label} must be a valid 10-digit mobile number`);
  return d;
};
const dateOr = (v, label) => { const t = text(v, 10); if (t && !isDate(t)) throw new Bad(`${label} is not valid`); return t; };
// Verhoeff check digit, as used by Aadhaar: catches typing mistakes.
const D5 = (a, b) => a < 5 ? (b < 5 ? (a + b) % 5 : (a + b - 5) % 5 + 5) : (b < 5 ? (a - 5 - b + 5) % 5 + 5 : (a - b + 5) % 5);
const P = [[0,1,2,3,4,5,6,7,8,9],[1,5,7,6,2,8,3,0,9,4]];
for (let i = 2; i < 8; i++) P.push(P[1].map((_, j) => P[i - 1][P[1][j]]));
const aadhaarOk = (s) => /^[2-9]\d{11}$/.test(s) && [...s].reverse().reduce((c, n, i) => D5(c, P[i % 8][n]), 0) === 0;
const aadhaar = (v, required) => {
  const d = String(v ?? '').replace(/\D/g, '');
  if (!d && !required) return '';
  if (!aadhaarOk(d)) throw new Bad('Aadhaar number is not valid. Please check all 12 digits');
  return d;
};
const branchId = async (v) => { const b = await one('branches', v); if (!b) throw new Bad('Select a branch'); return b.id; };
const planId = async (v) => (v ? (await one('plans', v))?.id ?? null : null);
// Room types and the number of beds in one room. Three are built in and the admin can add more
// (id "r" and a number). A branch stores how many rooms it has of each, under the type's id.
const BASIC = [{ id: 'single', name: 'Single room', beds: 1 }, { id: 'double', name: 'Double room', beds: 2 }, { id: 'triple', name: 'Triple room', beds: 3 }];
const roomTypes = async () => [...BASIC, ...(await all('room_types')).map((t) => ({ id: 'r' + t.id, name: t.name, beds: t.beds, own: true })).sort((a, b) => a.beds - b.beds || byName(a, b))];
const taken = async (branch_id, room_type) => (await all('students', { branch_id, room_type, status: 'active' }, { name: 1 })).length;
const findType = async (v) => { const t = (await roomTypes()).find((x) => x.id === text(v, 20)); if (!t) throw new Bad('Select a room type'); return t; };
const roomTypeOr = async (v) => (text(v, 20) ? (await findType(v)).id : '');
// Only active students take up a bed. `old` is the student before an edit: they may keep the bed they have.
async function roomType(v, branch_id, old) {
  if (!text(v, 20)) return '';
  const t = await findType(v);
  if (old?.status === 'active' && old.branch_id === branch_id && old.room_type === t.id) return t.id;
  const b = await one('branches', branch_id);
  if (!b[t.id]) throw new Bad(`${b.name} has no rooms of the type ${t.name}`);
  if (await taken(branch_id, t.id) >= b[t.id] * t.beds) throw new Bad(`${t.name}: all beds in ${b.name} are full`, 409);
  return t.id;
}
// Checks a room type made by the admin. `id` is the type being edited.
function typeRow(b, types, id) {
  const name = need(b.name, 'Room type name', 40), beds = Number(b.beds);
  if (!Number.isInteger(beds) || beds < 1 || beds > 50) throw new Bad(`${name}: beds in one room must be between 1 and 50`);
  if (types.some((t) => t.id !== id && t.name.toLowerCase() === name.toLowerCase())) throw new Bad(`The room type ${name} already exists`);
  return { name, beds };
}
const student = async (id) => { const s = await one('students', id); if (!s) throw new Bad('Student not found', 404); return s; };

/* ---------- monthly fees ---------- */
const chargeId = (sid, month) => sid * 1000000 + (month === 'deposit' ? 0 : Number(month.replace('-', '')));
const addCharge = (sid, month, amount) => upsertNew(col('charges'), chargeId(sid, month), { student_id: sid, month, amount, paid: 0, payments: [] });
// One charge per active student per month, from fee_start to the current month.
async function ensureCharges() {
  const now = thisMonth();
  const list = await all('students', { status: 'active', fee_start: { $lte: now }, billed_to: { $lt: now } });
  await Promise.all(list.map((s) => fillMonths(s, now)));
}
async function fillMonths(s, now) {
  for (let m = s.billed_to >= s.fee_start ? addMonth(s.billed_to) : s.fee_start; m <= now; m = addMonth(m)) await addCharge(s.id, m, s.monthly_fee);
  await col('students').updateOne({ _id: s.id, status: 'active' }, { $set: { billed_to: now } });
}
// Brings a student's charges in line after an edit. Months with a payment never change.
async function syncCharges(s, old) {
  if (s.status !== 'active') return;
  const c = col('charges'), now = thisMonth();
  // Only a later start month removes fees. Dues from an earlier stay are kept.
  if (old) await c.deleteMany({ student_id: s.id, month: { $ne: 'deposit', $gte: old.fee_start, $lt: s.fee_start }, paid: 0 });
  if (s.monthly_fee !== old?.monthly_fee) await c.updateMany({ student_id: s.id, month: { $ne: 'deposit', $gte: now }, paid: 0 }, { $set: { amount: s.monthly_fee } });
  await fillMonths({ ...s, billed_to: '' }, now);
  if (s.deposit > 0) await addCharge(s.id, 'deposit', s.deposit);
  if (s.deposit !== old?.deposit) await c.updateOne({ _id: chargeId(s.id, 'deposit'), paid: 0 }, { $set: { amount: s.deposit } });
}

/* ---------- students and documents ---------- */
// Documents the forms ask for. The admin can add more (id "d" and a number).
const BASIC_DOCS = [{ id: 'photo', name: 'Photo' }, { id: 'aadhaar_front', name: 'Aadhaar (front)' }, { id: 'aadhaar_back', name: 'Aadhaar (back)' }, { id: 'other', name: 'Other document' }];
const MAX_DOC_TYPES = 10;
const docTypes = async () => [...BASIC_DOCS, ...(await all('doc_types')).sort((a, b) => a.id - b.id).map((t) => ({ id: 'd' + t.id, name: t.name, own: true }))];

// Files go to Cloudinary as "authenticated": their address works only with a signature, which is
// kept in MongoDB and never sent to a browser. Pages load files from /documents/:id after login.
const EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/avif': 'avif', 'image/gif': 'gif', 'application/pdf': 'pdf' };
async function cloud(action, params) {
  if (!CLOUD.name || !CLOUD.key || !CLOUD.secret) throw new Bad('Cloudinary is not fully set up: add all three CLOUDINARY settings in the hosting settings', 503);
  const body = new FormData(); for (const [k, v] of Object.entries(params)) body.append(k, v);
  let r, d = {};
  try {
    r = await fetch(`https://api.cloudinary.com/v1_1/${encodeURIComponent(CLOUD.name)}/image/${action}`, { method: 'POST', body, headers: { Authorization: 'Basic ' + Buffer.from(`${CLOUD.key}:${CLOUD.secret}`).toString('base64') }, signal: AbortSignal.timeout(45000) });
    d = await r.json();
  } catch (e) { d = { error: { message: e.message } }; }
  if (!r?.ok || d.error) {
    console.error(`Cloudinary ${action} failed:`, r?.status, d.error?.message);
    throw new Bad(r?.status === 401 ? 'Cloudinary refused the login. Check the CLOUDINARY settings in the hosting settings' : 'The document storage (Cloudinary) did not respond. Please try again', 502);
  }
  return d;
}
async function cloudPut(d) {
  const jpg = !EXT[d.mime]; // browsers cannot show HEIC and TIFF, so Cloudinary turns these into JPG
  const r = await cloud('upload', { ...(jpg && { format: 'jpg' }), file: new Blob([d.data], { type: d.mime }), type: 'authenticated', public_id: `${DB_NAME}/${newToken(16)}` });
  return { url: r.secure_url, public_id: r.public_id, ...(jpg && { mime: 'image/jpeg' }) };
}
const cloudDrop = (d) => (d.public_id ? cloud('destroy', { public_id: d.public_id, type: 'authenticated', invalidate: 'true' }) : null);
async function cloudGet(d) {
  const p = { format: EXT[d.mime], public_id: d.public_id, timestamp: Math.floor(Date.now() / 1000), type: 'authenticated' };
  const signature = crypto.createHash('sha1').update(Object.entries(p).map(([k, v]) => `${k}=${v}`).join('&') + CLOUD.secret).digest('hex');
  // Free accounts do not deliver PDFs by address, so the download API is the second way.
  for (const u of [d.url, `https://api.cloudinary.com/v1_1/${encodeURIComponent(CLOUD.name)}/image/download?${new URLSearchParams({ ...p, api_key: CLOUD.key, signature })}`]) {
    try { const r = await fetch(u, { signal: AbortSignal.timeout(30000) }); if (r.ok) return Buffer.from(await r.arrayBuffer()); console.error('Cloudinary file not delivered:', r.status, r.headers.get('x-cld-error') || ''); } catch (e) { console.error('Cloudinary file not delivered:', e.message); }
  }
  throw new Bad('The document could not be loaded from Cloudinary. Please try again', 502);
}
function sniff(b) {
  if (b.length < 12) return null;
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return 'image/png';
  if (b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') return 'image/webp';
  if (b.toString('latin1', 0, 5) === '%PDF-') return 'application/pdf';
  if (b.toString('latin1', 4, 8) === 'ftyp') { // iPhone photos (HEIC) and AVIF
    const brands = b.toString('latin1', 8, Math.min(b.length, b.readUInt32BE(0), 80));
    if (/avi[fs]/.test(brands)) return 'image/avif';
    if (/hei[cxms]|hev[cxms]|mif1|msf1/.test(brands)) return 'image/heic';
  }
  if (/^GIF8[79]a/.test(b.toString('latin1', 0, 6))) return 'image/gif';
  if (/^(II\*\0|MM\0\*)/.test(b.toString('latin1', 0, 4))) return 'image/tiff';
  if (b.toString('latin1', 0, 2) === 'BM' && b.readUInt32LE(6) === 0) return 'image/bmp';
  return null;
}
async function readDocs(form) {
  const docs = [];
  for (const { id: kind, name: label } of await docTypes()) {
    const f = form.get(kind);
    if (!f || typeof f === 'string' || !f.size) continue;
    if (f.size > MAX_FILE) throw new Bad(`${label}: file must be smaller than 5 MB`);
    const buf = Buffer.from(await f.arrayBuffer());
    const type = sniff(buf);
    if (!type) throw new Bad(`${label}: only photos (JPG, PNG, WEBP, HEIC, AVIF, GIF, BMP, TIFF) or PDF files are allowed`);
    docs.push({ kind, label, mime: type, data: buf });
  }
  return docs;
}
async function addDocs(id, docs) {
  for (const { data, ...d } of docs) {
    const kept = CLOUD_ON ? await cloudPut({ data, mime: d.mime }) : { data };
    try { await insert('documents', { student_id: id, ...d, ...kept }); } catch (e) { await cloudDrop(kept)?.catch(() => {}); throw e; }
  }
}
async function dropStudent(id) {
  for (const d of await all('documents', { student_id: id }, { data: 0 })) { await cloudDrop(d); await remove('documents', d.id); }
  await col('charges').deleteMany({ student_id: id }); await remove('students', id);
}
// Saves a student with documents and fees. If any part fails, nothing is left behind.
async function createStudent(row, docs) {
  const id = await insert('students', { ...BLANK, ...row });
  try { await addDocs(id, docs); await syncCharges(await student(id)); return id; } catch (e) { await dropStudent(id).catch(() => {}); throw e; }
}
const BLANK = { aadhaar: '', room: '', room_type: '', plan_id: null, monthly_fee: 0, deposit: 0, join_date: '', fee_start: '', leave_date: '', billed_to: '' };

async function personal(b, strict) {
  return {
    branch_id: await branchId(b.branch_id), name: need(b.name, 'Name', 80), whatsapp: phone(b.whatsapp, 'WhatsApp number', true),
    email: text(b.email, 120), dob: dateOr(b.dob, 'Date of birth'), gender: text(b.gender, 20),
    guardian: strict ? need(b.guardian, 'Guardian name', 80) : text(b.guardian, 80), guardian_phone: phone(b.guardian_phone, 'Guardian number', strict),
    address: strict ? need(b.address, 'Address', 300) : text(b.address, 300), institute: text(b.institute, 120),
  };
}
async function stay(b, old) {
  const join_date = dateOr(b.join_date, 'Joining date') || today();
  const fee_start = text(b.fee_start, 7) || thisMonth();
  if (fee_start !== old?.fee_start && (!isMonth(fee_start) || fee_start < addMonth(thisMonth(), -36) || fee_start > addMonth(thisMonth(), 12))) throw new Bad('The fee start month is not valid');
  return { room: text(b.room, 20), room_type: await roomType(b.room_type, await branchId(b.branch_id), old), plan_id: await planId(b.plan_id), monthly_fee: money(b.monthly_fee, 'Monthly fee'), deposit: money(b.deposit, 'Security deposit'), join_date, fee_start };
}
/* ---------- auth ---------- */
const hashPw = (pw, salt) => new Promise((ok, no) => crypto.scrypt(pw, salt, 64, (e, k) => (e ? no(e) : ok(k.toString('hex')))));
const sha = (t) => crypto.createHash('sha256').update(t).digest('hex');
const checkPw = async (pw) => { const a = await one('admin', 1); return !!a && crypto.timingSafeEqual(Buffer.from(await hashPw(String(pw ?? ''), a.salt), 'hex'), Buffer.from(a.hash, 'hex')); };
const cookie = (req) => /(?:^|;\s*)sid=([\w-]+)/.exec(req.headers.cookie || '')?.[1];
const authed = async (req) => { const t = cookie(req); return !!t && !!await col('sessions').findOne({ _id: sha(t), expires: { $gt: new Date() } }); };
async function startSession(req, res) {
  const t = newToken();
  await col('sessions').insertOne({ _id: sha(t), expires: new Date(Date.now() + SESSION_DAYS * 864e5) });
  const secure = TRUST_PROXY && req.headers['x-forwarded-proto']?.startsWith('https') ? '; Secure' : '';
  res.setHeader('Set-Cookie', `sid=${t}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${SESSION_DAYS * 86400}${secure}`);
}
const goodPw = (p) => { if (typeof p !== 'string' || p.length < 8 || p.length > 200) throw new Bad('Password must have at least 8 characters'); return p; };
const hits = new Map();
setInterval(() => { const n = Date.now(); for (const [k, v] of hits) if (v.until < n) hits.delete(k); }, 6e5).unref();
function limit(req, name, max, minutes) {
  const ip = (ON_RENDER && req.headers['cf-connecting-ip']) || (TRUST_PROXY && String(req.headers['x-forwarded-for'] || '').split(',').pop().trim()) || req.socket.remoteAddress;
  const k = name + ip, n = Date.now();
  let h = hits.get(k);
  if (!h || h.until < n) hits.set(k, h = { c: 0, until: n + minutes * 6e4 });
  if (++h.c > max) throw new Bad('Too many attempts. Please try again later', 429);
  return () => hits.delete(k);
}

/* ---------- request bodies ---------- */
async function raw(req) {
  if (Number(req.headers['content-length']) > MAX_BODY) throw new Bad('The files are too large', 413);
  const parts = []; let n = 0;
  for await (const c of req) { n += c.length; if (n > MAX_BODY) throw new Bad('The files are too large', 413); parts.push(c); }
  return Buffer.concat(parts);
}
async function json(req) {
  if (!/^application\/json/.test(req.headers['content-type'] || '')) throw new Bad('Invalid request', 415);
  try { const v = JSON.parse((await raw(req)).toString() || '{}'); if (v && typeof v === 'object') return v; } catch (e) { if (e instanceof Bad) throw e; }
  throw new Bad('Invalid request');
}
async function form(req) {
  const type = req.headers['content-type'] || '';
  if (!type.startsWith('multipart/form-data')) throw new Bad('Invalid request', 415);
  const buf = await raw(req);
  try { return await new Response(buf, { headers: { 'content-type': type } }).formData(); } catch { throw new Bad('The form could not be read. Please send it again'); }
}
const fields = (f) => Object.fromEntries([...f].filter(([, v]) => typeof v === 'string'));

/* ---------- API: public ---------- */
const open = {
  'GET /api/me': async (req) => ({ setup: !await one('admin', 1), in: await authed(req), hostel: await setting('hostel') }),
  'POST /api/setup': async (req, res) => {
    const b = await json(req);
    const username = need(b.username, 'Username', 40), pw = goodPw(b.password), hostel = need(b.hostel, 'Hostel name', 80);
    const salt = newToken(16), hash = await hashPw(pw, salt);
    if (!await upsertNew(col('admin'), 1, { username, salt, hash })) throw new Bad('An admin account already exists', 409);
    await setSetting('hostel', hostel); await startSession(req, res); return { ok: true };
  },
  'POST /api/login': async (req, res) => {
    const clear = limit(req, 'login', 10, 15), b = await json(req);
    const ok = await checkPw(b.password);
    if (!ok || (await one('admin', 1)).username !== text(b.username, 40)) throw new Bad('Wrong username or password', 401);
    clear(); await startSession(req, res); return { ok: true };
  },
  'POST /api/logout': async (req, res) => { const t = cookie(req); if (t) await col('sessions').deleteOne({ _id: sha(t) }); res.setHeader('Set-Cookie', 'sid=; HttpOnly; Path=/; Max-Age=0'); return { ok: true }; },
  'GET /api/join/:token': async (req, res, token) => { await joinOk(token); return { hostel: await setting('hostel'), branches: await Promise.all((await all('branches')).sort(byName).map(async (b) => ({ id: b.id, name: b.name, address: b.address, rooms: await offered(b) }))), docs: (await docTypes()).filter((t) => t.own) }; },
  'POST /api/join/:token': async (req, res, token) => {
    await joinOk(token); limit(req, 'join', 40, 60);
    const f = await form(req), b = fields(f);
    if (b.consent !== 'yes') throw new Bad('Please tick the consent box');
    const who = await personal(b, true), rooms = await offered(await one('branches', who.branch_id));
    // The choice is a wish: the bed is taken only when the admin admits the student.
    const room_type = rooms.some((r) => !r.full) ? await roomType(need(b.room_type, 'Room type'), who.branch_id) : '';
    const row = { ...who, room_type, aadhaar: aadhaar(b.aadhaar, true), status: 'pending', source: 'link', created: new Date().toISOString() };
    const docs = await readDocs(f);
    if (!docs.some((d) => d.kind === 'aadhaar_front')) throw new Bad('A photo of the Aadhaar card (front) is required');
    await createStudent(row, docs);
    return { ok: true };
  },
};
const offered = async (b) => Promise.all((await roomTypes()).filter((t) => b[t.id]).map(async (t) => ({ type: t.id, name: t.name, beds: t.beds, full: await taken(b.id, t.id) >= b[t.id] * t.beds })));
const joinOk = async (t) => { if (t !== await setting('join_token')) throw new Bad('This link is no longer active. Please ask the hostel for a new one.', 404); };

/* ---------- API: admin only ---------- */
const CHANGED = 'This fee was just changed. Please try again';
const count = (v, label) => { const n = Number(v || 0); if (!Number.isInteger(n) || n < 0 || n > 2000) throw new Bad(`${label}: enter a whole number`); return n; };
async function branchRow(b, id) {
  const r = { name: need(b.name, 'Branch name', 80), address: text(b.address, 300), phone: phone(b.phone, 'Branch phone', false) };
  const types = await roomTypes(), fresh = [];
  for (const t of types) {
    r[t.id] = count(b[t.id], t.name);
    const n = id ? await taken(Number(id), t.id) : 0;
    if (n > r[t.id] * t.beds) throw new Bad(`${t.name}: ${n} students are staying, so ${r[t.id]} rooms are not enough`);
  }
  // Room types typed in the branch form itself. All are checked before any is saved.
  for (const x of Array.isArray(b.new_types) ? b.new_types.slice(0, 20) : []) fresh.push({ ...typeRow(x, [...types, ...fresh]), rooms: count(x.rooms, 'Number of rooms') });
  for (const { rooms, ...x } of fresh) r['r' + await insert('room_types', x)] = rooms;
  if (!id || types.some((t) => r[t.id]) || fresh.length) r.beds = 0; // a branch made before room types keeps its old bed total
  return r;
}
const planRow = async (b) => {
  const r = { branch_id: b.branch_id ? await branchId(b.branch_id) : null, room_type: await roomTypeOr(b.room_type), name: need(b.name, 'Plan name', 80), rent: money(b.rent, 'Room rent'), mess: money(b.mess, 'Mess'), other: money(b.other, 'Other charges'), deposit: money(b.deposit, 'Deposit') };
  if (!(r.rent + r.mess + r.other)) throw new Bad('The monthly fee cannot be 0');
  return r;
};
const admin = {
  'GET /api/all': async () => {
    await ensureCharges();
    const [types, docs, set, branches, plans, students, documents, charges] = await Promise.all([roomTypes(), docTypes(), all('settings'), all('branches'), all('plans'), all('students'), all('documents', {}, { data: 0, url: 0, public_id: 0 }), all('charges')]);
    const get = (k) => set.find((x) => x.id === k)?.value;
    return {
      today: today(),
      settings: { hostel: get('hostel'), due_day: get('due_day'), join_token: get('join_token'), storage: CLOUD_ON ? 'Cloudinary' : 'MongoDB' },
      room_types: types,
      doc_types: docs,
      branches: branches.map((b) => ({ ...b, beds: types.reduce((n, t) => n + (b[t.id] || 0) * t.beds, 0) || b.beds })).sort(byName),
      plans: plans.map((p) => ({ room_type: '', ...p, amount: p.rent + p.mess + p.other })).sort(byName),
      students: students.map((s) => ({ room_type: '', ...s, aadhaar: s.aadhaar && s.aadhaar.slice(-4) })).sort(byName),
      documents: documents.sort((a, b) => a.id - b.id),
      charges: charges.map(({ payments, ...c }) => c).sort((a, b) => a.month.localeCompare(b.month)),
      payments: charges.flatMap((c) => c.payments.map((p) => ({ ...p, charge_id: c.id }))).sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id),
    };
  },
  'POST /api/branches': async (req) => ({ id: await insert('branches', await branchRow(await json(req))) }),
  'PUT /api/branches/:id': async (req, res, id) => { if (!await update('branches', id, await branchRow(await json(req), id))) throw new Bad('Branch not found', 404); return { ok: true }; },
  'DELETE /api/branches/:id': async (req, res, id) => {
    if (await col('students').findOne({ branch_id: Number(id) })) throw new Bad('This branch has students (including past ones), so it cannot be deleted', 409);
    await col('plans').deleteMany({ branch_id: Number(id) }); await remove('branches', id); return { ok: true };
  },
  'POST /api/room-types': async (req) => ({ id: await insert('room_types', typeRow(await json(req), await roomTypes())) }),
  'PUT /api/room-types/:id': async (req, res, id) => {
    const types = await roomTypes(), key = 'r' + Number(id); if (!types.some((t) => t.id === key)) throw new Bad('Room type not found', 404);
    const row = typeRow(await json(req), types, key);
    for (const b of await all('branches')) { const n = await taken(b.id, key); if (n > (b[key] || 0) * row.beds) throw new Bad(`${n} students are staying in these rooms in ${b.name}, so ${row.beds} beds per room are not enough`); }
    await update('room_types', id, row); return { ok: true };
  },
  'DELETE /api/room-types/:id': async (req, res, id) => {
    const key = 'r' + Number(id), b = (await all('branches')).find((x) => x[key]);
    if (b) throw new Bad(`${b.name} has rooms of this type. Set them to 0 in that branch first`, 409);
    if (await col('plans').findOne({ room_type: key })) throw new Bad('A fee plan uses this room type. Change or delete that plan first', 409);
    await col('students').updateMany({ room_type: key }, { $set: { room_type: '' } }); await remove('room_types', id); return { ok: true };
  },
  // Uploads a tiny photo and PDF to Cloudinary, reads them back and deletes them.
  'POST /api/storage-test': async (req) => {
    limit(req, 'storage', 10, 15);
    if (!CLOUD_ON) throw new Bad('Cloudinary is not set up yet. Documents are saved in MongoDB');
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
    const body = '%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 72 72]>>endobj\n';
    const at = [1, 2, 3].map((n) => String(body.indexOf(`${n} 0 obj`)).padStart(10, '0') + ' 00000 n \n').join('');
    const pdf = Buffer.from(`${body}xref\n0 4\n0000000000 65535 f \n${at}trailer<</Size 4/Root 1 0 R>>\nstartxref\n${body.length}\n%%EOF`);
    for (const d of [{ mime: 'image/png', data: png }, { mime: 'application/pdf', data: pdf }]) {
      const kept = await cloudPut(d);
      try { if (sniff(await cloudGet({ mime: d.mime, ...kept })) !== d.mime) throw new Bad(`The test ${EXT[d.mime]} did not come back correctly`, 502); } finally { await cloudDrop(kept); }
    }
    return { ok: true };
  },
  'POST /api/doc-types': async (req) => {
    const name = need((await json(req)).name, 'Document name', 60), types = await docTypes();
    if (types.some((t) => t.name.toLowerCase() === name.toLowerCase())) throw new Bad(`${name} is already in the list`);
    if (types.length >= BASIC_DOCS.length + MAX_DOC_TYPES) throw new Bad(`You can add at most ${MAX_DOC_TYPES} documents`);
    return { id: 'd' + await insert('doc_types', { name }), name, own: true };
  },
  'DELETE /api/doc-types/:id': async (req, res, id) => { await remove('doc_types', id); return { ok: true }; }, // files already uploaded stay
  'POST /api/plans': async (req) => ({ id: await insert('plans', await planRow(await json(req))) }),
  'PUT /api/plans/:id': async (req, res, id) => { if (!await update('plans', id, await planRow(await json(req)))) throw new Bad('Plan not found', 404); return { ok: true }; },
  'DELETE /api/plans/:id': async (req, res, id) => { await remove('plans', id); await col('students').updateMany({ plan_id: Number(id) }, { $set: { plan_id: null } }); return { ok: true }; },

  'POST /api/students': async (req) => {
    const f = await form(req), b = fields(f);
    const row = { ...await personal(b, false), ...await stay(b), aadhaar: aadhaar(b.aadhaar, false), status: 'active', source: 'admin', created: new Date().toISOString() };
    const docs = await readDocs(f);
    return { id: await createStudent(row, docs) };
  },
  'PUT /api/students/:id': async (req, res, id) => {
    const b = await json(req), s = await student(id);
    const row = { ...await personal(b, false), ...(s.status === 'pending' ? {} : await stay(b, s)) };
    if (text(b.aadhaar, 20)) row.aadhaar = aadhaar(b.aadhaar, true);
    await update('students', id, row); await syncCharges(await student(id), s); return { ok: true };
  },
  // Accept a new form, or bring back a student who had left.
  'POST /api/students/:id/activate': async (req, res, id) => {
    const b = await json(req); if ((await student(id)).status === 'active') throw new Bad('This student is already active', 409);
    const row = { ...await stay(b), branch_id: await branchId(b.branch_id), status: 'active', leave_date: '' };
    await update('students', id, row); await syncCharges(await student(id)); return { ok: true };
  },
  'POST /api/students/:id/leave': async (req, res, id) => {
    const d = dateOr((await json(req)).leave_date, 'Leaving date') || today();
    if ((await student(id)).status !== 'active') throw new Bad('This student is not active', 409);
    await update('students', id, { status: 'left', leave_date: d });
    await col('charges').deleteMany({ student_id: Number(id), month: { $ne: 'deposit', $gt: d.slice(0, 7) }, paid: 0 });
    return { ok: true };
  },
  'DELETE /api/students/:id': async (req, res, id) => { await dropStudent((await student(id)).id); return { ok: true }; },
  'GET /api/students/:id/aadhaar': async (req, res, id) => ({ aadhaar: (await student(id)).aadhaar }),
  'POST /api/students/:id/documents': async (req, res, id) => {
    await student(id); const docs = await readDocs(await form(req)); if (!docs.length) throw new Bad('Choose a file');
    await addDocs(Number(id), docs); return { ok: true };
  },
  'DELETE /api/documents/:id': async (req, res, id) => { const d = await one('documents', id); if (d) { await cloudDrop(d); await remove('documents', id); } return { ok: true }; },
  // Adds the next month in advance, so a fee can be taken early.
  'POST /api/students/:id/advance': async (req, res, id) => {
    const s = await student(id); if (s.status !== 'active') throw new Bad('This student is not active', 409);
    const last = (await all('charges', { student_id: s.id, month: { $ne: 'deposit' } }, { month: 1 })).map((c) => c.month).sort().pop();
    const m = last ? addMonth(last) : s.fee_start;
    if (m > addMonth(thisMonth(), 12)) throw new Bad('You can add at most 12 months in advance');
    await addCharge(s.id, m, s.monthly_fee); return { ok: true };
  },
  'PUT /api/charges/:id': async (req, res, id) => {
    const amount = money((await json(req)).amount, 'Fee');
    const c = await one('charges', id);
    if (!c) throw new Bad('Fee not found', 404); if (amount < c.paid) throw new Bad(`₹${c.paid} is already paid, so the fee cannot be lower than that`);
    if (!(await col('charges').updateOne({ _id: c.id, paid: c.paid }, { $set: { amount } })).matchedCount) throw new Bad(CHANGED, 409); return { ok: true };
  },
  'POST /api/payments': async (req) => {
    const b = await json(req), amount = money(b.amount, 'Amount'), date = dateOr(b.date, 'Date') || today();
    if (!amount) throw new Bad('Enter an amount');
    if (!['Cash', 'UPI', 'Bank', 'Card'].includes(b.mode)) throw new Bad('Select a payment method');
    const c = await one('charges', b.charge_id); if (!c) throw new Bad('Fee not found', 404);
    if (amount > c.amount - c.paid) throw new Bad(`Only ₹${c.amount - c.paid} is due here`);
    const id = await nextId('payments');
    // Goes through only if nobody changed this fee in the meantime, so it can never be overpaid.
    const r = await col('charges').updateOne({ _id: c.id, paid: c.paid, amount: c.amount }, { $push: { payments: { id, amount, mode: b.mode, date, note: text(b.note, 120) } }, $inc: { paid: amount } });
    if (!r.matchedCount) throw new Bad(CHANGED, 409);
    return { id };
  },
  'DELETE /api/payments/:id': async (req, res, id) => {
    const c = await col('charges').findOne({ 'payments.id': Number(id) }), p = c?.payments.find((x) => x.id === Number(id));
    if (p) await col('charges').updateOne({ _id: c._id, 'payments.id': p.id }, { $pull: { payments: { id: p.id } }, $inc: { paid: -p.amount } });
    return { ok: true };
  },

  'PUT /api/settings': async (req) => {
    const b = await json(req), hostel = need(b.hostel, 'Hostel name', 80), day = Number(b.due_day);
    if (!Number.isInteger(day) || day < 1 || day > 28) throw new Bad('The due day must be between 1 and 28');
    await setSetting('hostel', hostel); await setSetting('due_day', day); return { ok: true };
  },
  'POST /api/new-link': async () => { await setSetting('join_token', newToken(9)); return { ok: true }; },
  'POST /api/password': async (req, res) => {
    limit(req, 'pw', 10, 15); const b = await json(req); goodPw(b.password);
    if (!await checkPw(b.old)) throw new Bad('The old password is wrong');
    const salt = newToken(16); await update('admin', 1, { salt, hash: await hashPw(b.password, salt) });
    await col('sessions').deleteMany({}); await startSession(req, res); return { ok: true };
  },
};

/* ---------- pages ---------- */
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const label = (m) => (m === 'deposit' ? 'Security deposit' : `${MONTHS[m.slice(5) - 1]} ${m.slice(0, 4)} fee`);
async function receipt(id) {
  const c = await col('charges').findOne({ 'payments.id': Number(id) }), pay = c?.payments.find((x) => x.id === Number(id));
  if (!pay) throw new Bad('Receipt not found', 404);
  const s = await student(c.student_id), b = await one('branches', s.branch_id);
  const p = { ...pay, month: c.month, total: c.amount, paid: c.paid, name: s.name, room: s.room, branch: b?.name || '', baddr: b?.address };
  const r = (k, v) => `<tr><th>${k}</th><td>${esc(v)}</td></tr>`, rs = (n) => '₹' + n.toLocaleString('en-IN');
  return `<!DOCTYPE html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Receipt ${p.id}</title><link rel="stylesheet" href="/style.css"><body class="receipt"><main><h1>${esc(await setting('hostel'))}</h1><p>${esc(p.branch)}${p.baddr ? ', ' + esc(p.baddr) : ''}</p><h2>Fee receipt no. ${p.id}</h2><table>${r('Name', p.name)}${p.room ? r('Room', p.room) : ''}${r('For', label(p.month))}${r('Date', p.date.split('-').reverse().join('-'))}${r('Method', p.mode + (p.note ? ` (${p.note})` : ''))}${r('Total fee', rs(p.total))}<tr class="big"><th>Paid</th><td>${rs(p.amount)}</td></tr>${r('Balance due', rs(p.total - p.paid))}</table><button class="btn main" id="print">Print</button></main><script src="/print.js"></script></body></html>`;
}
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml' };
const PAGES = new Set(fs.readdirSync(PUBLIC));

function match(table, method, url) {
  for (const key of Object.keys(table)) {
    const [m, p] = key.split(' '); if (m !== method) continue;
    const a = p.split('/'), b = url.split('/'); if (a.length !== b.length) continue;
    if (a.every((x, i) => x[0] === ':' || x === b[i])) return [table[key], a.reduce((v, x, i) => (x[0] === ':' ? b[i] : v), undefined)];
  }
}
async function handle(req, res) {
  const url = new URL(req.url, 'http://x').pathname;
  res.setHeader('X-Content-Type-Options', 'nosniff'); res.setHeader('Referrer-Policy', 'same-origin'); res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Content-Security-Policy', "default-src 'self'; img-src 'self' blob: data:; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; frame-ancestors 'self'; form-action 'self'; base-uri 'none'");
  const send = (type, body) => { res.setHeader('Content-Type', type); res.end(body); };
  if (url.startsWith('/api/')) {
    res.setHeader('Cache-Control', 'no-store');
    if (req.method !== 'GET' && req.headers.origin) { // block requests sent by other websites
      let host; try { host = new URL(req.headers.origin).host; } catch { /* bad origin */ }
      if (host !== req.headers.host) throw new Bad('This request came from another website', 403);
    }
    await connect();
    let hit = match(open, req.method, url);
    if (!hit) { if (!await authed(req)) throw new Bad('Please log in first', 401); hit = match(admin, req.method, url); }
    if (!hit) throw new Bad('Not found', 404);
    return send('application/json; charset=utf-8', JSON.stringify(await hit[0](req, res, hit[1])));
  }
  if (url === '/healthz') return send('text/plain', 'ok');
  if (req.method !== 'GET' && req.method !== 'HEAD') throw new Bad('Not found', 404);
  const priv = /^\/(documents|receipt)\/(\d+)$/.exec(url);
  if (priv) {
    res.setHeader('Cache-Control', 'private, no-store');
    await connect(); if (!await authed(req)) throw new Bad('Please log in first', 401);
    if (priv[1] === 'receipt') return send(TYPES['.html'], await receipt(priv[2]));
    const d = await one('documents', priv[2]); if (!d) throw new Bad('Document not found', 404);
    if (d.public_id) return send(d.mime, await cloudGet(d));
    return send(d.mime, Buffer.isBuffer(d.data) ? d.data : Buffer.from(d.data.buffer).subarray(0, d.data.position));
  }
  const name = url === '/' ? 'index.html' : /^\/join\/[\w-]+$/.test(url) ? 'join.html' : url.slice(1);
  if (!PAGES.has(name)) throw new Bad('Page not found', 404);
  res.setHeader('Cache-Control', 'no-cache');
  send(TYPES[path.extname(name)] || 'application/octet-stream', fs.readFileSync(path.join(PUBLIC, name)));
}
const server = http.createServer((req, res) => handle(req, res).catch((e) => {
  if (!(e instanceof Bad)) console.error(e);
  if (res.headersSent) return res.destroy();
  const isApi = req.url.startsWith('/api/'), msg = e instanceof Bad ? e.message : 'Something went wrong on the server. Please try again';
  res.writeHead(e.status || 500, { 'Content-Type': (isApi ? 'application/json' : 'text/plain') + '; charset=utf-8', Connection: 'close' });
  res.end(isApi ? JSON.stringify({ error: msg }) : msg);
}));
server.listen(PORT, () => { console.log(`Hostel manager is running on port ${PORT}`); connect().catch((e) => console.error(e.message)); });
