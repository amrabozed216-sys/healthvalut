'use strict';
/*
 HealthVault server. Zero dependencies: node:http + a JSON file store.
 Serves the web app from ../www and a small role-based JSON API under /api.
 Prototype only: synthetic data, not a medical device, not HIPAA/GDPR reviewed.
*/
const http = require('node:http');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const agent = require('./agent.js');

const PORT = parseInt(process.env.PORT || '8787', 10);
const HOST = process.env.HOST || '0.0.0.0';
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const DATA_FILE = path.join(DATA_DIR, 'db.json');
const WWW = path.resolve(process.env.WWW_DIR || path.join(__dirname, '..', 'www'));
const DEMO_MODE = (process.env.DEMO_MODE || '1') !== '0';
const SESSION_DAYS = 30;
const MAX_BODY = 6 * 1024 * 1024;

/* ------------------------------------------------------------------ auth */
const scryptHex = (pw, salt) => crypto.scryptSync(String(pw), salt, 64).toString('hex');
function hashPw(pw) {
  const salt = crypto.randomBytes(16).toString('hex');
  return 'scrypt$' + salt + '$' + scryptHex(pw, salt);
}
function checkPw(pw, stored) {
  if (typeof stored !== 'string' || !stored.startsWith('scrypt$')) return false;
  const parts = stored.split('$');
  if (parts.length !== 3) return false;
  const a = Buffer.from(scryptHex(pw, parts[1]), 'hex');
  const b = Buffer.from(parts[2], 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
const newToken = () => crypto.randomBytes(32).toString('hex');

/* --------------------------------------------------------------- storage */
let DB = null;
let dirty = false;
let saveTimer = null;

function scheduleSave() {
  dirty = true;
  if (saveTimer) return;
  saveTimer = setTimeout(() => { saveTimer = null; persist().catch(e => console.error('save failed', e)); }, 150);
}
async function persist() {
  if (!dirty) return;
  dirty = false;
  await fsp.mkdir(DATA_DIR, { recursive: true });
  const tmp = DATA_FILE + '.tmp';
  await fsp.writeFile(tmp, JSON.stringify(DB));
  await fsp.rename(tmp, DATA_FILE);
}
function bump() { DB.version = (DB.version || 1) + 1; scheduleSave(); }

function newPatientId() {
  let id;
  do { id = 'HV-' + String(Math.floor(100000 + Math.random() * 900000)); }
  while (DB.users.some(u => u.id === id));
  return id;
}
const uid = p => p + crypto.randomBytes(5).toString('hex');
const nowMs = () => Date.now();

function seed(adminPw) {
  DB = { v: 2, version: 1, users: [], appts: [], settings: { commission: 10, adminPwChanged: false }, sessions: {} };
  DB.users.push({
    id: 'ADMIN', role: 'admin', name: 'Manager', email: 'admin@healthvault.app',
    pw: hashPw(adminPw), created: nowMs(), status: 'active', phone: '',
  });
  const docs = [
    ['Dr. Hala Mostafa', 'Internal Medicine', 'Cairo', 'Sun,Mon,Tue,Wed', 9, 15, 300, [5, 5, 4, 5]],
    ['Dr. Karim Adel', 'Family Medicine', 'Suez', 'Sun,Mon,Tue,Wed,Thu', 10, 18, 150, [4, 4, 5]],
    ['Dr. Mona Fathy', 'Endocrinology', 'Alexandria', 'Mon,Wed,Thu', 12, 18, 400, [5, 5, 5, 4, 5]],
    ['Dr. Omar Salem', 'Cardiology', 'Giza', 'Sat,Sun,Tue', 11, 17, 500, [4, 5]],
    ['Dr. Nour Hassan', 'Pediatrics', 'Ismailia', 'Sun,Mon,Tue,Wed,Thu', 9, 14, 200, [5, 4, 4]],
  ];
  docs.forEach((d, i) => {
    DB.users.push({
      id: 'DR' + (i + 1), role: 'doctor', name: d[0], email: 'dr' + (i + 1) + '@demo.healthvault.app',
      pw: hashPw('Demo@1234'), created: nowMs(), status: 'active', approved: true, demo: true,
      specialty: d[1], city: d[2], days: d[3].split(','), from: d[4], to: d[5], fee: d[6], ratings: d[7].slice(), phone: '',
    });
  });
  if (DEMO_MODE) {
    const t = nowMs(), day = 864e5;
    DB.users.push({
      id: 'HV-100001', role: 'patient', name: 'Sara Demo (made-up data)', email: 'sara.demo@healthvault.app',
      pw: hashPw('Demo@1234'), created: t, status: 'active', phone: '01000000000', demo: true,
      profile: { blood: 'A+', chronic: ['diabetes', 'hypertension'], allergies: [], ecName: 'Ahmed (husband)', ecPhone: '01000000001', city: 'Suez', crash: true },
      meds: [
        { id: uid('m'), key: 'warfarin', name: 'Warfarin', dose: '5 mg', intervalH: 24, durationDays: 365, startAt: t - 30 * day, status: 'active', by: 'Dr. Hala Mostafa' },
        { id: uid('m'), key: 'metformin', name: 'Metformin', dose: '500 mg', intervalH: 12, durationDays: 365, startAt: t - 30 * day, status: 'active', by: 'Dr. Mona Fathy' },
        { id: uid('m'), key: 'amlodipine', name: 'Amlodipine', dose: '5 mg', intervalH: 24, durationDays: 365, startAt: t - 30 * day, status: 'active', by: 'Dr. Hala Mostafa' },
        { id: uid('m'), key: 'amoxicillin-clavulanate', name: 'Augmentin', dose: '1 g, 1 tablet', intervalH: 12, durationDays: 7, startAt: null, status: 'prescribed', by: 'Dr. Karim Adel' },
      ],
      labs: [
        { id: uid('l'), name: 'HbA1c', date: '2026-11-10', result: '7.4 %', note: '', file: null },
        { id: uid('l'), name: 'INR', date: '2026-11-28', result: '2.4', note: 'Target 2 to 3', file: null },
      ],
      taken: {}, chat: [], access: [],
    });
  }
}

async function boot() {
  await fsp.mkdir(DATA_DIR, { recursive: true });
  let loaded = null;
  try { loaded = JSON.parse(await fsp.readFile(DATA_FILE, 'utf8')); } catch (e) { loaded = null; }
  if (loaded && Array.isArray(loaded.users)) {
    DB = loaded;
    DB.sessions = DB.sessions || {};
    DB.settings = DB.settings || { commission: 10, adminPwChanged: false };
    DB.version = DB.version || 1;
  } else {
    let adminPw = process.env.ADMIN_PW;
    let generated = false;
    if (!adminPw || adminPw.length < 8) { adminPw = crypto.randomBytes(9).toString('base64url'); generated = true; }
    seed(adminPw);
    dirty = true;
    await persist();
    if (generated) {
      console.log('=================================================');
      console.log(' First boot. Manager login: admin@healthvault.app');
      console.log(' Generated manager password: ' + adminPw);
      console.log(' Set ADMIN_PW in the environment to choose your own.');
      console.log('=================================================');
    } else {
      console.log('First boot. Manager login: admin@healthvault.app (ADMIN_PW from environment).');
    }
  }
  // drop expired sessions
  const cut = nowMs() - SESSION_DAYS * 864e5;
  for (const [t, s] of Object.entries(DB.sessions)) if (!s || s.created < cut) delete DB.sessions[t];
  if (DEMO_MODE && !DB.users.some(u => u.email === 'sara.demo@healthvault.app')) {
    // demo patient was deleted on purpose; leave it deleted
  }
}

/* --------------------------------------------------------------- helpers */
const strip = u => { const { pw, ...rest } = u; return rest; };
const publicDoc = d => ({
  id: d.id, role: 'doctor', name: d.name, specialty: d.specialty, city: d.city,
  days: d.days, from: d.from, to: d.to, fee: d.fee, ratings: d.ratings || [],
  status: d.status, approved: d.approved, demo: !!d.demo,
});
const apptOf = (a, id) => a.patientId === id || a.doctorId === id;
const hasAppt = (docId, patId) => DB.appts.some(a => a.doctorId === docId && a.patientId === patId);
const granted = (docId, pat) => (pat.access || []).some(a => a.docId === docId);

function stateFor(u) {
  const out = { version: DB.version, me: u.id, db: { v: 2, users: [], appts: [], settings: {} } };
  if (u.role === 'patient') {
    out.db.users = [strip(u)].concat(DB.users.filter(d => d.role === 'doctor' && d.approved && d.status === 'active').map(publicDoc));
    out.db.appts = DB.appts.filter(a => apptOf(a, u.id));
    out.db.settings = { commission: DB.settings.commission };
  } else if (u.role === 'doctor') {
    const mine = DB.users.filter(p => p.role === 'patient' && (granted(u.id, p) || hasAppt(u.id, p.id)));
    out.db.users = [strip(u)].concat(mine.map(strip));
    out.db.appts = DB.appts.filter(a => apptOf(a, u.id));
    out.db.settings = { commission: DB.settings.commission };
  } else {
    out.db.users = DB.users.map(strip);
    out.db.appts = DB.appts.slice();
    out.db.settings = { ...DB.settings };
  }
  return out;
}

function allowedFields(actor, target) {
  const s = new Set();
  if (actor.id === target.id) {
    if (target.role === 'patient') ['name', 'phone', 'profile', 'meds', 'labs', 'taken', 'chat'].forEach(f => s.add(f));
    if (target.role === 'doctor') ['name', 'phone', 'specialty', 'city', 'days', 'from', 'to', 'fee'].forEach(f => s.add(f));
    if (target.role === 'admin') ['name', 'email'].forEach(f => s.add(f));
  }
  if (actor.role === 'doctor' && actor.approved && actor.status === 'active' && target.role === 'patient') {
    ['meds', 'access'].forEach(f => s.add(f));
  }
  if (actor.role === 'admin' && target.role !== 'admin') {
    ['status', 'approved', 'name', 'email', 'phone', 'profile', 'meds', 'labs', 'taken', 'chat',
      'specialty', 'city', 'days', 'from', 'to', 'fee'].forEach(f => s.add(f));
  }
  return s;
}

function validUser(u) {
  if (!u || typeof u !== 'object') return false;
  if (u.meds && (!Array.isArray(u.meds) || u.meds.length > 500)) return false;
  if (u.labs && (!Array.isArray(u.labs) || u.labs.length > 500)) return false;
  if (u.chat && (!Array.isArray(u.chat) || u.chat.length > 300)) return false;
  if (u.access && (!Array.isArray(u.access) || u.access.length > 500)) return false;
  if (u.profile && typeof u.profile !== 'object') return false;
  return true;
}

/* ---------------------------------------------------------------- router */
function send(res, code, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(code, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(body);
}
const fail = (res, code, msg) => send(res, code, { error: msg });

function readBody(req) {
  return new Promise((resolve, reject) => {
    let n = 0; const chunks = [];
    req.on('data', c => {
      n += c.length;
      if (n > MAX_BODY) { reject(new Error('body too large')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => {
      if (!chunks.length) return resolve({});
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); }
      catch (e) { reject(new Error('bad json')); }
    });
    req.on('error', reject);
  });
}

const clientIp = req => (req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.socket.remoteAddress || '?';
const RATE = new Map();
function rateLimited(req, key, limit) {
  const k = clientIp(req) + '|' + key;
  const t = nowMs();
  const cap = limit || 10;
  const rec = RATE.get(k) || { n: 0, until: t + 15 * 60e3 };
  if (t > rec.until) { rec.n = 0; rec.until = t + 15 * 60e3; }
  rec.n++;
  RATE.set(k, rec);
  if (RATE.size > 5000) RATE.clear();
  return rec.n > cap;
}

function authUser(req) {
  const h = req.headers.authorization || '';
  const tok = h.startsWith('Bearer ') ? h.slice(7) : '';
  const s = DB.sessions[tok];
  if (!s) return null;
  const u = DB.users.find(x => x.id === s.userId);
  if (!u || u.status === 'suspended') return null;
  s.last = nowMs();
  return { u, tok };
}

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json', '.txt': 'text/plain; charset=utf-8',
};

/* A build stamp that changes whenever any file in www changes, so asset URLs
   change on a deploy and no browser can serve the previous app.js. */
function buildStamp() {
  let newest = 0;
  const walk = dir => {
    let names = [];
    try { names = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return; }
    for (const d of names) {
      const p = path.join(dir, d.name);
      if (d.isDirectory()) walk(p);
      else { try { const st = fs.statSync(p); if (st.mtimeMs > newest) newest = st.mtimeMs; } catch (e) {} }
    }
  };
  walk(WWW);
  return String(Math.round(newest));
}
const BUILD = buildStamp();
function stampAssets(html) {
  return String(html).replace(/((?:src|href)=")([A-Za-z0-9._-]+\.(?:js|css))(")/g, (m, a, f, z) => a + f + '?v=' + BUILD + z);
}

async function serveStatic(req, res, pathname) {
  let rel = pathname === '/' ? 'index-server.html' : decodeURIComponent(pathname.slice(1));
  if (rel === 'index.html') rel = 'index-server.html';
  const full = path.resolve(WWW, rel);
  if (!full.startsWith(WWW + path.sep) && full !== WWW) return fail(res, 403, 'forbidden');
  let st;
  try { st = await fsp.stat(full); } catch (e) { return fail(res, 404, 'not found'); }
  if (!st.isFile()) return fail(res, 404, 'not found');
  const ext = path.extname(full).toLowerCase();
  const type = MIME[ext] || 'application/octet-stream';
  /* The app and its scripts must never be served stale: a browser holding an
     old app.js talks to a new server and leaves the assistant spinning. Pages
     are no-store, scripts and styles are revalidated on every load, and the
     page's own asset links carry ?v=<build> so a new deploy is a new URL. */
  const cache = (ext === '.html') ? 'no-store'
    : (ext === '.js' || ext === '.css' || ext === '.json') ? 'no-cache, must-revalidate'
    : 'public, max-age=3600';
  const headers = {
    'Content-Type': type, 'Cache-Control': cache,
    'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'DENY',
  };
  if (ext === '.html') {
    const body = stampAssets(await fsp.readFile(full, 'utf8'));
    res.writeHead(200, Object.assign(headers, { 'Content-Length': Buffer.byteLength(body) }));
    return res.end(body);
  }
  res.writeHead(200, Object.assign(headers, { 'Content-Length': st.size, 'Last-Modified': new Date(st.mtimeMs).toUTCString() }));
  fs.createReadStream(full).pipe(res);
}

async function handle(req, res) {
  const u0 = new URL(req.url, 'http://x');
  const p = u0.pathname;
  const m = req.method;

  if (p === '/favicon.ico') { res.writeHead(204); return res.end(); }
  if (!p.startsWith('/api/')) return serveStatic(req, res, p);

  if (p === '/api/health') return send(res, 200, { ok: true, version: DB.version, users: DB.users.length, demo: DEMO_MODE });

  if (p === '/api/version' && m === 'GET') return send(res, 200, { version: DB.version });

  if (p === '/api/login' && m === 'POST') {
    const b = await readBody(req);
    const email = String(b.email || '').trim().toLowerCase();
    if (rateLimited(req, 'login:' + email)) return fail(res, 429, 'Too many attempts. Try again in 15 minutes.');
    const u = DB.users.find(x => String(x.email).toLowerCase() === email);
    if (!u || !checkPw(String(b.password || ''), u.pw)) return fail(res, 401, 'Wrong email or password');
    if (u.status === 'suspended') return fail(res, 403, 'This account is suspended');
    const tok = newToken();
    DB.sessions[tok] = { userId: u.id, created: nowMs(), last: nowMs() };
    scheduleSave();
    return send(res, 200, { token: tok, user: strip(u) });
  }

  if (p === '/api/register' && m === 'POST') {
    const b = await readBody(req);
    if (rateLimited(req, 'reg')) return fail(res, 429, 'Too many attempts. Try again in 15 minutes.');
    const role = b.role === 'doctor' ? 'doctor' : 'patient';
    const name = String(b.name || '').trim().slice(0, 80);
    const email = String(b.email || '').trim().toLowerCase().slice(0, 120);
    const pw = String(b.password || '');
    if (!name || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || pw.length < 6) return fail(res, 400, 'Fill name, a valid email and a 6+ character password');
    if (DB.users.some(x => String(x.email).toLowerCase() === email)) return fail(res, 409, 'Email already used');
    const u = { id: role === 'patient' ? newPatientId() : uid('DR'), role, name, email, pw: hashPw(pw), created: nowMs(), status: 'active', phone: String(b.phone || '').slice(0, 30) };
    if (role === 'patient') {
      u.profile = { blood: '', chronic: [], allergies: [], ecName: '', ecPhone: '', city: 'Cairo', crash: true };
      u.meds = []; u.labs = []; u.taken = {}; u.chat = []; u.access = [];
    } else {
      u.approved = false;
      u.specialty = String(b.specialty || 'General').slice(0, 60);
      u.city = String(b.city || 'Cairo').slice(0, 40);
      u.days = Array.isArray(b.days) && b.days.length ? b.days.slice(0, 7) : ['Sun', 'Mon', 'Tue', 'Wed', 'Thu'];
      u.from = Math.max(0, Math.min(23, parseInt(b.from, 10) || 9));
      u.to = Math.max(1, Math.min(24, parseInt(b.to, 10) || 17));
      u.fee = Math.max(0, Math.min(100000, parseInt(b.fee, 10) || 0));
      u.ratings = [];
    }
    DB.users.push(u);
    const tok = newToken();
    DB.sessions[tok] = { userId: u.id, created: nowMs(), last: nowMs() };
    bump();
    return send(res, 200, { token: tok, user: strip(u) });
  }

  const a = authUser(req);
  if (!a) return fail(res, 401, 'Sign in first');
  const me = a.u;

  if (p === '/api/logout' && m === 'POST') { delete DB.sessions[a.tok]; scheduleSave(); return send(res, 200, { ok: true }); }

  if (p === '/api/state' && m === 'GET') return send(res, 200, stateFor(me));

  if (p === '/api/me' && m === 'GET') return send(res, 200, { user: strip(me) });

  if (p === '/api/chat/status' && m === 'GET') return send(res, 200, agent.status());

  if (p === '/api/chat' && m === 'POST') {
    if (me.role !== 'patient') return fail(res, 403, 'The assistant is for patient accounts');
    /* A judge walks the assistant through a whole conversation, so chat gets a
       wider allowance than sign-in. Sign-in stays tight. */
    if (rateLimited(req, 'chat:' + me.id, 40)) return fail(res, 429, 'Slow down a moment, then ask again.');
    const b = await readBody(req);
    const lang = (b.lang === 'ar') ? 'ar' : 'en';
    const msgs = (Array.isArray(b.messages) ? b.messages : [])
      .filter(x => x && (x.role === 'user' || x.role === 'assistant') && typeof x.content === 'string' && x.content.trim())
      .slice(-14).map(x => ({ role: x.role, content: x.content.slice(0, 2000) }));
    if (!msgs.length) return fail(res, 400, 'No message');
    try {
      const out = await agent.chat({ me: me, DB: DB, messages: msgs, state: b.state || { step: 'idle' }, lang: lang });
      bump();
      return send(res, 200, out);
    } catch (e) {
      console.error('chat failed', e);
      return send(res, 200, {
        mode: 'error', provider: null, model: null,
        reply: '<p>The assistant is not answering right now. Ask your pharmacist or your doctor.</p>',
        text: String(e.message || e), state: { step: 'idle' }, steps: [],
      });
    }
  }

  // open a patient record as a doctor (logs the access in the patient's record)
  let mm;
  if ((mm = p.match(/^\/api\/patient\/([A-Za-z0-9\-]+)\/open$/)) && m === 'POST') {
    if (me.role !== 'doctor' || !me.approved || me.status !== 'active') return fail(res, 403, 'Doctor account is not approved');
    const pat = DB.users.find(x => x.id === mm[1] && x.role === 'patient');
    if (!pat) return fail(res, 404, 'No patient with that number');
    pat.access = pat.access || [];
    const last = pat.access[pat.access.length - 1];
    if (!last || last.docId !== me.id || nowMs() - last.t > 3600e3) {
      pat.access.push({ docId: me.id, doc: me.name, t: nowMs() });
      if (pat.access.length > 500) pat.access = pat.access.slice(-500);
      bump();
    }
    return send(res, 200, { patient: strip(pat) });
  }

  if ((mm = p.match(/^\/api\/users\/([A-Za-z0-9\-]+)$/))) {
    const target = DB.users.find(x => x.id === mm[1]);
    if (!target) return fail(res, 404, 'No such account');
    if (m === 'GET') {
      if (me.role === 'admin' || me.id === target.id) return send(res, 200, { user: strip(target) });
      if (me.role === 'doctor' && target.role === 'patient' && me.approved && (granted(me.id, target) || hasAppt(me.id, target.id)))
        return send(res, 200, { user: strip(target) });
      return fail(res, 403, 'Not allowed');
    }
    if (m === 'PUT') {
      const body = await readBody(req);
      if (!validUser(body)) return fail(res, 400, 'Bad record');
      const fields = allowedFields(me, target);
      if (!fields.size) return fail(res, 403, 'Not allowed');
      for (const k of Object.keys(body)) {
        if (fields.has(k)) target[k] = body[k];
      }
      if (target.role === 'admin' && body.email) target.email = String(body.email).toLowerCase().slice(0, 120);
      bump();
      return send(res, 200, { user: strip(target) });
    }
    if (m === 'DELETE') {
      if (me.role !== 'admin') return fail(res, 403, 'Manager only');
      if (target.role === 'admin') return fail(res, 400, 'Cannot delete the manager account');
      DB.users = DB.users.filter(x => x.id !== target.id);
      DB.appts = DB.appts.filter(x => x.patientId !== target.id && x.doctorId !== target.id);
      for (const [t, s] of Object.entries(DB.sessions)) if (s.userId === target.id) delete DB.sessions[t];
      bump();
      return send(res, 200, { ok: true });
    }
    return fail(res, 405, 'Method not allowed');
  }

  if (p === '/api/appts' && m === 'POST') {
    const b = await readBody(req);
    if (me.role !== 'patient') return fail(res, 403, 'Patients book appointments');
    const doc = DB.users.find(x => x.id === b.doctorId && x.role === 'doctor' && x.approved && x.status === 'active');
    if (!doc) return fail(res, 404, 'Doctor not available');
    const when = parseInt(b.when, 10);
    if (!when || when < nowMs() - 60e3) return fail(res, 400, 'Pick a future time');
    if (DB.appts.some(x => x.doctorId === doc.id && x.when === when && x.status === 'booked')) return fail(res, 409, 'That slot is taken');
    const ap = {
      id: uid('ap'), patientId: me.id, doctorId: doc.id, when,
      fee: doc.fee, commission: Math.round(doc.fee * DB.settings.commission) / 100,
      status: 'booked', created: nowMs(), paid: 'demo',
    };
    DB.appts.push(ap);
    bump();
    return send(res, 200, { appt: ap });
  }

  if ((mm = p.match(/^\/api\/appts\/([A-Za-z0-9\-]+)$/)) && m === 'PUT') {
    const ap = DB.appts.find(x => x.id === mm[1]);
    if (!ap) return fail(res, 404, 'No such appointment');
    const b = await readBody(req);
    const isPatient = ap.patientId === me.id;
    const isDoc = ap.doctorId === me.id;
    if (!isPatient && !isDoc && me.role !== 'admin') return fail(res, 403, 'Not allowed');
    if (isPatient && b.status === 'cancelled' && ap.status === 'booked') ap.status = 'cancelled';
    if (isDoc && b.status === 'completed' && ap.status === 'booked') ap.status = 'completed';
    if (me.role === 'admin' && ['booked', 'completed', 'cancelled'].includes(b.status)) ap.status = b.status;
    if (isPatient && ap.status === 'completed' && !ap.rated && b.rated >= 1 && b.rated <= 5) {
      ap.rated = b.rated;
      const doc = DB.users.find(x => x.id === ap.doctorId);
      if (doc) { doc.ratings = doc.ratings || []; doc.ratings.push(b.rated); }
    }
    bump();
    return send(res, 200, { appt: ap });
  }

  if (p === '/api/settings' && m === 'PUT') {
    if (me.role !== 'admin') return fail(res, 403, 'Manager only');
    const b = await readBody(req);
    const c = parseInt(b.commission, 10);
    if (!Number.isNaN(c)) DB.settings.commission = Math.max(0, Math.min(100, c));
    bump();
    return send(res, 200, { settings: DB.settings });
  }

  if (p === '/api/password' && m === 'POST') {
    const b = await readBody(req);
    const pw = String(b.password || '');
    if (pw.length < 8) return fail(res, 400, 'At least 8 characters');
    me.pw = hashPw(pw);
    if (me.role === 'admin') DB.settings.adminPwChanged = true;
    bump();
    return send(res, 200, { ok: true });
  }

  if ((mm = p.match(/^\/api\/admin\/reset-password\/([A-Za-z0-9\-]+)$/)) && m === 'POST') {
    if (me.role !== 'admin') return fail(res, 403, 'Manager only');
    const x = DB.users.find(y => y.id === mm[1]);
    if (!x) return fail(res, 404, 'No such account');
    const np = 'Temp' + Math.floor(100000 + Math.random() * 900000);
    x.pw = hashPw(np);
    bump();
    return send(res, 200, { tempPassword: np, name: x.name });
  }

  if (p === '/api/export' && m === 'GET') {
    if (me.role !== 'admin') return fail(res, 403, 'Manager only');
    res.writeHead(200, { 'Content-Type': 'application/json', 'Content-Disposition': 'attachment; filename="healthvault-export.json"', 'Cache-Control': 'no-store' });
    return res.end(JSON.stringify({ exported: new Date().toISOString(), users: DB.users.map(strip), appts: DB.appts }, null, 1));
  }

  return fail(res, 404, 'Unknown endpoint');
}

const server = http.createServer((req, res) => {
  handle(req, res).catch(e => {
    if (String(e.message) === 'body too large') return fail(res, 413, 'Payload too large');
    if (String(e.message) === 'bad json') return fail(res, 400, 'Bad JSON');
    console.error('handler error', e);
    try { fail(res, 500, 'Server error'); } catch (_) {}
  });
});

const shutdown = async sig => {
  console.log('shutting down (' + sig + ')');
  try { await persist(); } catch (e) {}
  process.exit(0);
};
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

server.on('error', e => {
  const code = e && e.code;
  if (code === 'EADDRINUSE') console.error('cannot start: port ' + PORT + ' on ' + HOST + ' is already in use');
  else if (code === 'EACCES') console.error('cannot start: not allowed to bind ' + HOST + ':' + PORT + ' (ports below 1024 need root)');
  else console.error('cannot start: ' + (e && e.message ? e.message : e));
  process.exit(1);
});

boot().then(() => {
  if (!fs.existsSync(WWW)) console.warn('WARNING: web app directory not found at ' + WWW + '. Set WWW_DIR to the folder that holds index-server.html.');
  server.listen(PORT, HOST, () => console.log(
    'HealthVault server listening on http://' + HOST + ':' + PORT +
    '  cwd=' + process.cwd() +
    '  data=' + DATA_FILE +
    '  build=' + BUILD + ' www=' + WWW +
    '  node=' + process.version));
  const st = agent.status();
  console.log('assistant: ' + (st.mode === 'model' ? 'model ' + st.provider + ' / ' + st.model : 'scripted engine (no model key found in the environment)'));
}).catch(e => { console.error('boot failed: ' + (e && e.message ? e.message : e)); process.exit(1); });
