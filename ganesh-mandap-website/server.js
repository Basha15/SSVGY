import { createServer } from 'node:http';
import { readFile, writeFile, mkdir, stat, unlink } from 'node:fs/promises';
import { createWriteStream, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const publicDir = path.join(__dirname, 'public');
const uploadDir = path.join(publicDir, 'uploads');
const dataDir = path.join(__dirname, 'data');
const dbPath = path.join(dataDir, 'mandap.sqlite');
const port = Number(process.env.PORT || 3000);

await mkdir(uploadDir, { recursive: true });
await mkdir(dataDir, { recursive: true });

const db = new DatabaseSync(dbPath);
db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS settings (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  mandap_name TEXT NOT NULL,
  about TEXT NOT NULL,
  address TEXT NOT NULL,
  phone TEXT NOT NULL,
  email TEXT NOT NULL,
  map_embed TEXT NOT NULL,
  chaturthi_date TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS people (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  role TEXT NOT NULL,
  phone TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('leader', 'member')),
  photo TEXT,
  sort_order INTEGER DEFAULT 0
);
CREATE TABLE IF NOT EXISTS announcements (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  icon TEXT DEFAULT 'bell',
  sort_order INTEGER DEFAULT 0,
  updated_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS gallery (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  section TEXT NOT NULL,
  image TEXT NOT NULL,
  uploaded_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
`);

const defaultPassword = hashPassword('admin123');
db.prepare('INSERT OR IGNORE INTO users (username, password_hash) VALUES (?, ?)').run('admin', defaultPassword);
db.prepare(`
INSERT OR IGNORE INTO settings
(id, mandap_name, about, address, phone, email, map_embed, chaturthi_date)
VALUES (1, ?, ?, ?, ?, ?, ?, ?)
`).run(
  'Sri Ganesh Mandap',
  'Our Ganesh Mandap brings people together every year for pooja, annaprasadam, cultural service and peaceful visarjan.',
  'Your street, your area, your city',
  '+91 98765 43210',
  'ganeshmandap@example.com',
  'https://www.google.com/maps?q=Hyderabad%20Ganesh%20Mandap&output=embed',
  '2026-09-14T00:00:00+05:30'
);

seedPeople();
seedAnnouncements();
seedGallery();

const mimeTypes = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.mp3': 'audio/mpeg'
};

createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host}`);
    if (url.pathname.startsWith('/api/')) {
      await handleApi(req, res, url);
      return;
    }
    await serveStatic(req, res, url.pathname);
  } catch (error) {
    console.error(error);
    sendJson(res, 500, { error: 'Something went wrong. Please try again.' });
  }
}).listen(port, () => {
  console.log(`Ganesh Mandap website running at http://localhost:${port}`);
});

async function handleApi(req, res, url) {
  if (req.method === 'GET' && url.pathname === '/api/site') {
    sendJson(res, 200, getSiteData());
    return;
  }

  if (req.method === 'POST' && url.pathname === '/api/login') {
    const body = await readJson(req);
    const user = db.prepare('SELECT * FROM users WHERE username = ?').get(body.username || '');
    if (!user || user.password_hash !== hashPassword(body.password || '')) {
      sendJson(res, 401, { error: 'Wrong username or password' });
      return;
    }
    const sessionId = crypto.randomBytes(32).toString('hex');
    const expires = Date.now() + 1000 * 60 * 60 * 12;
    db.prepare('INSERT INTO sessions (id, user_id, expires_at) VALUES (?, ?, ?)').run(sessionId, user.id, expires);
    res.setHeader('Set-Cookie', `mandap_session=${sessionId}; HttpOnly; SameSite=Lax; Path=/; Max-Age=43200`);
    sendJson(res, 200, { ok: true });
    return;
  }

  if (req.method === 'POST' && url.pathname === '/api/logout') {
    const sessionId = getCookie(req, 'mandap_session');
    if (sessionId) db.prepare('DELETE FROM sessions WHERE id = ?').run(sessionId);
    res.setHeader('Set-Cookie', 'mandap_session=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0');
    sendJson(res, 200, { ok: true });
    return;
  }

  const user = requireAdmin(req, res);
  if (!user) return;

  if (req.method === 'GET' && url.pathname === '/api/admin/data') {
    sendJson(res, 200, getSiteData());
    return;
  }

  if (req.method === 'POST' && url.pathname === '/api/admin/settings') {
    const body = await readJson(req);
    db.prepare(`
      UPDATE settings SET mandap_name=?, about=?, address=?, phone=?, email=?, map_embed=?, chaturthi_date=? WHERE id=1
    `).run(body.mandap_name, body.about, body.address, body.phone, body.email, body.map_embed, body.chaturthi_date);
    sendJson(res, 200, { ok: true });
    return;
  }

  if (req.method === 'POST' && url.pathname === '/api/admin/people') {
    const body = await readJson(req);
    if (body.id) {
      db.prepare('UPDATE people SET name=?, role=?, phone=?, type=?, photo=?, sort_order=? WHERE id=?')
        .run(body.name, body.role, body.phone, body.type, body.photo || '', Number(body.sort_order || 0), body.id);
    } else {
      db.prepare('INSERT INTO people (name, role, phone, type, photo, sort_order) VALUES (?, ?, ?, ?, ?, ?)')
        .run(body.name, body.role, body.phone, body.type, body.photo || '', Number(body.sort_order || 0));
    }
    sendJson(res, 200, { ok: true });
    return;
  }

  if (req.method === 'DELETE' && url.pathname.startsWith('/api/admin/people/')) {
    db.prepare('DELETE FROM people WHERE id=?').run(Number(url.pathname.split('/').pop()));
    sendJson(res, 200, { ok: true });
    return;
  }

  if (req.method === 'POST' && url.pathname === '/api/admin/announcements') {
    const body = await readJson(req);
    if (body.id) {
      db.prepare('UPDATE announcements SET title=?, body=?, icon=?, sort_order=?, updated_at=CURRENT_TIMESTAMP WHERE id=?')
        .run(body.title, body.body, body.icon || 'bell', Number(body.sort_order || 0), body.id);
    } else {
      db.prepare('INSERT INTO announcements (title, body, icon, sort_order) VALUES (?, ?, ?, ?)')
        .run(body.title, body.body, body.icon || 'bell', Number(body.sort_order || 0));
    }
    sendJson(res, 200, { ok: true });
    return;
  }

  if (req.method === 'DELETE' && url.pathname.startsWith('/api/admin/announcements/')) {
    db.prepare('DELETE FROM announcements WHERE id=?').run(Number(url.pathname.split('/').pop()));
    sendJson(res, 200, { ok: true });
    return;
  }

  if (req.method === 'POST' && url.pathname === '/api/admin/gallery') {
    const parsed = await readMultipart(req);
    const image = parsed.files.image ? await saveUpload(parsed.files.image) : '';
    if (!image) {
      sendJson(res, 400, { error: 'Please select an image.' });
      return;
    }
    db.prepare('INSERT INTO gallery (title, section, image) VALUES (?, ?, ?)')
      .run(parsed.fields.title || 'Ganesh photo', parsed.fields.section || 'Ganesh 2025', image);
    sendJson(res, 200, { ok: true });
    return;
  }

  if (req.method === 'DELETE' && url.pathname.startsWith('/api/admin/gallery/')) {
    const id = Number(url.pathname.split('/').pop());
    const row = db.prepare('SELECT image FROM gallery WHERE id=?').get(id);
    db.prepare('DELETE FROM gallery WHERE id=?').run(id);
    if (row?.image?.startsWith('/uploads/')) {
      await unlink(path.join(publicDir, row.image)).catch(() => {});
    }
    sendJson(res, 200, { ok: true });
    return;
  }

  sendJson(res, 404, { error: 'Not found' });
}

function getSiteData() {
  return {
    settings: db.prepare('SELECT * FROM settings WHERE id=1').get(),
    leaders: db.prepare("SELECT * FROM people WHERE type='leader' ORDER BY sort_order, id").all(),
    members: db.prepare("SELECT * FROM people WHERE type='member' ORDER BY sort_order, id").all(),
    announcements: db.prepare('SELECT * FROM announcements ORDER BY sort_order, id').all(),
    gallery: db.prepare('SELECT * FROM gallery ORDER BY uploaded_at DESC, id DESC').all()
  };
}

function requireAdmin(req, res) {
  const sessionId = getCookie(req, 'mandap_session');
  if (!sessionId) {
    sendJson(res, 401, { error: 'Please login first' });
    return null;
  }
  const session = db.prepare('SELECT * FROM sessions WHERE id=? AND expires_at > ?').get(sessionId, Date.now());
  if (!session) {
    sendJson(res, 401, { error: 'Session expired. Please login again.' });
    return null;
  }
  return db.prepare('SELECT id, username FROM users WHERE id=?').get(session.user_id);
}

async function serveStatic(req, res, pathname) {
  const cleanPath = pathname === '/' ? '/index.html' : decodeURIComponent(pathname);
  const filePath = path.normalize(path.join(publicDir, cleanPath));
  if (!filePath.startsWith(publicDir)) {
    res.writeHead(403).end('Forbidden');
    return;
  }
  try {
    const fileStat = await stat(filePath);
    if (!fileStat.isFile()) throw new Error('Not a file');
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, { 'Content-Type': mimeTypes[ext] || 'application/octet-stream' });
    res.end(await readFile(filePath));
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Page not found');
  }
}

async function readJson(req) {
  const raw = await readBody(req);
  return raw.length ? JSON.parse(raw.toString('utf8')) : {};
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', chunk => chunks.push(chunk));
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

async function readMultipart(req) {
  const contentType = req.headers['content-type'] || '';
  const boundary = contentType.match(/boundary=(.+)$/)?.[1];
  if (!boundary) return { fields: {}, files: {} };
  const body = await readBody(req);
  const parts = body.toString('binary').split(`--${boundary}`);
  const fields = {};
  const files = {};
  for (const part of parts) {
    if (!part.includes('Content-Disposition')) continue;
    const [rawHeaders, rawContent] = part.split('\r\n\r\n');
    if (!rawContent) continue;
    const name = rawHeaders.match(/name="([^"]+)"/)?.[1];
    const filename = rawHeaders.match(/filename="([^"]*)"/)?.[1];
    let content = rawContent;
    if (content.endsWith('\r\n')) content = content.slice(0, -2);
    if (filename) {
      files[name] = {
        filename,
        data: Buffer.from(content, 'binary')
      };
    } else if (name) {
      fields[name] = Buffer.from(content, 'binary').toString('utf8');
    }
  }
  return { fields, files };
}

async function saveUpload(file) {
  const safeExt = path.extname(file.filename).toLowerCase().replace(/[^.\w]/g, '') || '.jpg';
  const name = `${Date.now()}-${crypto.randomBytes(6).toString('hex')}${safeExt}`;
  const target = path.join(uploadDir, name);
  await writeFile(target, file.data);
  return `/uploads/${name}`;
}

function sendJson(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(data));
}

function getCookie(req, name) {
  return (req.headers.cookie || '')
    .split(';')
    .map(value => value.trim().split('='))
    .find(([key]) => key === name)?.[1];
}

function hashPassword(password) {
  return crypto.createHash('sha256').update(`ganesh-mandap:${password}`).digest('hex');
}

function seedPeople() {
  const count = db.prepare('SELECT COUNT(*) AS count FROM people').get().count;
  if (count) return;
  const rows = [
    ['Ravi Kumar', 'President', '+91 90000 11111', 'leader', '', 1],
    ['Suresh Reddy', 'Treasurer', '+91 90000 22222', 'leader', '', 2],
    ['Mahesh', 'Decoration Team', '+91 90000 33333', 'member', '', 3],
    ['Ganesh', 'Pooja Support', '+91 90000 44444', 'member', '', 4],
    ['Arjun', 'Annaprasadam Team', '+91 90000 55555', 'member', '', 5]
  ];
  const insert = db.prepare('INSERT INTO people (name, role, phone, type, photo, sort_order) VALUES (?, ?, ?, ?, ?, ?)');
  rows.forEach(row => insert.run(...row));
}

function seedAnnouncements() {
  const count = db.prepare('SELECT COUNT(*) AS count FROM announcements').get().count;
  if (count) return;
  const rows = [
    ['Annaprasadam Dates', 'Will be announced soon', 'utensils', 1],
    ['Visarjan Date', 'Will be announced soon', 'water', 2],
    ['Daily Pooja', 'Morning and evening pooja timings will be updated here.', 'diya', 3]
  ];
  const insert = db.prepare('INSERT INTO announcements (title, body, icon, sort_order) VALUES (?, ?, ?, ?)');
  rows.forEach(row => insert.run(...row));
}

function seedGallery() {
  const count = db.prepare('SELECT COUNT(*) AS count FROM gallery').get().count;
  if (count) return;
  const rows = [
    ['Committee Members', 'Our Group Members', '/assets/gallery/committee-members-2025.jpeg'],
    ['Ganesh 2025 Main Darshan', 'Ganesh 2025', '/assets/gallery/ganesh-2025-main.jpeg'],
    ['Ganesh 2025 Lights Decoration', 'Ganesh 2025', '/assets/gallery/ganesh-2025-lights.jpeg'],
    ['Ganesh 2025 Close Darshan', 'Ganesh 2025', '/assets/gallery/ganesh-2025-close.jpeg'],
    ['Ganesh 2024 Darshan', 'Ganesh 2024', '/assets/gallery/ganesh-2024.jpeg'],
    ['Ganesh 2022 Darshan', 'Ganesh 2022', '/assets/gallery/ganesh-2022.png']
  ];
  const insert = db.prepare('INSERT INTO gallery (title, section, image) VALUES (?, ?, ?)');
  rows.forEach(row => insert.run(...row));
}
