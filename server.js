const express = require('express');
const http = require('http');
const WebSocket = require('ws');
const path = require('path');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const fs = require('fs');

// ============ ПРОСТАЯ БАЗА ДАННЫХ (JSON) ============
const DB_FILE = 'db.json';
let db = { users: [], messages: [], sessions: [] };

if (fs.existsSync(DB_FILE)) {
  try { db = JSON.parse(fs.readFileSync(DB_FILE, 'utf8')); } catch (e) {}
}

function saveDB() {
  fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2));
}

// ============ ХЕЛПЕРЫ ============
function getSession(token) {
  if (!token) return null;
  return db.sessions.find(s => s.token === token);
}
function getUser(id) {
  return db.users.find(u => u.id === id);
}
function makeToken() {
  return crypto.randomBytes(32).toString('hex');
}
function auth(req, res, next) {
  const token = (req.headers.authorization || '').replace(/^Bearer\s+/, '');
  const s = getSession(token);
  if (!s) return res.status(401).json({ error: 'Unauthorized' });
  const u = getUser(s.user_id);
  if (!u) return res.status(401).json({ error: 'Unauthorized' });
  req.user = u;
  next();
}

// ============ EXPRESS ============
const app = express();
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

app.post('/api/register', (req, res) => {
  const username = String(req.body.username || '').trim();
  const password = String(req.body.password || '');
  if (username.length < 3 || username.length > 20)
    return res.status(400).json({ error: 'Имя: 3–20 символов' });
  if (password.length < 6)
    return res.status(400).json({ error: 'Пароль минимум 6 символов' });
  if (db.users.find(u => u.username === username))
    return res.status(409).json({ error: 'Это имя уже занято' });

  const hash = bcrypt.hashSync(password, 10);
  const newUser = { id: Date.now(), username, password_hash: hash, created_at: Date.now() };
  db.users.push(newUser);

  const token = makeToken();
  db.sessions.push({ token, user_id: newUser.id, created_at: Date.now() });
  saveDB();

  res.json({ token, user: { id: newUser.id, username } });
});

app.post('/api/login', (req, res) => {
  const username = String(req.body.username || '').trim();
  const password = String(req.body.password || '');
  const user = db.users.find(u => u.username === username);
  if (!user || !bcrypt.compareSync(password, user.password_hash))
    return res.status(401).json({ error: 'Неверное имя или пароль' });

  const token = makeToken();
  db.sessions.push({ token, user_id: user.id, created_at: Date.now() });
  saveDB();
  res.json({ token, user: { id: user.id, username: user.username } });
});

app.get('/api/me', auth, (req, res) => res.json(req.user));

app.get('/api/users', auth, (req, res) => {
  const rows = db.users.filter(u => u.id !== req.user.id).map(u => {
    const unread = db.messages.filter(m => m.from_id === u.id && m.to_id === req.user.id && !m.read).length;
    const lastMsg = db.messages.filter(m => (m.from_id === u.id && m.to_id === req.user.id) || (m.from_id === req.user.id && m.to_id === u.id));
    const lastTs = lastMsg.length ? Math.max(...lastMsg.map(m => m.ts)) : 0;
    return { id: u.id, username: u.username, unread, lastTs };
  }).sort((a, b) => b.lastTs - a.lastTs || a.username.localeCompare(b.username));
  res.json(rows);
});

app.get('/api/messages/:peerId', auth, (req, res) => {
  const peerId = Number(req.params.peerId);
  if (!peerId) return res.status(400).json({ error: 'Bad peer' });

  const messages = db.messages.filter(m =>
    (m.from_id === req.user.id && m.to_id === peerId) || (m.from_id === peerId && m.to_id === req.user.id)
  ).sort((a, b) => a.ts - b.ts);

  let changed = false;
  messages.forEach(m => {
    if (m.from_id === peerId && m.to_id === req.user.id && !m.read) {
      m.read = 1; changed = true;
    }
  });
  if (changed) {
    saveDB();
    sendTo(peerId, { type: 'read', byId: req.user.id });
  }
  res.json(messages);
});

// ============ WEBSOCKET ============
const server = http.createServer(app);
const wss = new WebSocket.Server({ server });
const online = new Map();

function addOnline(id, ws) {
  if (!online.has(id)) online.set(id, new Set());
  online.get(id).add(ws);
}
function removeOnline(id, ws) {
  const s = online.get(id);
  if (!s) return;
  s.delete(ws);
  if (s.size === 0) online.delete(id);
}
function sendTo(id, data) {
  const set = online.get(id);
  if (!set) return;
  const payload = JSON.stringify(data);
  for (const ws of set) if (ws.readyState === WebSocket.OPEN) ws.send(payload);
}
function broadcast(data) {
  const payload = JSON.stringify(data);
  for (const set of online.values())
    for (const ws of set) if (ws.readyState === WebSocket.OPEN) ws.send(payload);
}
function broadcastOnline() {
  broadcast({ type: 'online', users: [...online.keys()] });
}

wss.on('connection', (ws) => {
  let user = null;
  const timeout = setTimeout(() => { if (!user) ws.close(4001, 'Auth timeout'); }, 5000);

  ws.on('message', (raw) => {
    let msg;
    try { msg = JSON.parse(raw); } catch { return; }
    if (!user) {
      if (msg.type !== 'auth' || typeof msg.token !== 'string') return ws.close(4001, 'Auth required');
      const s = getSession(msg.token);
      if (!s) return ws.close(4001, 'Invalid token');
      const u = getUser(s.user_id);
      if (!u) return ws.close(4001, 'Invalid user');
      user = u;
      clearTimeout(timeout);
      addOnline(user.id, ws);
      broadcastOnline();
      return;
    }
    if (msg.type === 'message') {
      const toId = Number(msg.toId);
      const text = String(msg.text || '').slice(0, 4000).trim();
      if (!text || !toId || !getUser(toId)) return;

      const newMsg = { id: Date.now(), from_id: user.id, to_id: toId, text, ts: Date.now(), read: 0 };
      db.messages.push(newMsg);
      saveDB();

      const payload = { type: 'message', id: newMsg.id, fromId: user.id, toId, text, ts: newMsg.ts, read: 0 };
      sendTo(user.id, payload);
      sendTo(toId, payload);
    }
  });

  ws.on('close', () => {
    clearTimeout(timeout);
    if (user) { removeOnline(user.id, ws); broadcastOnline(); }
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, '0.0.0.0', () => console.log(`Server on ${PORT}`));
