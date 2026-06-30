/* ============================================================
   ShubhMilan Backend
   Express (REST API) + Socket.IO (real-time updates) +
   simple JSON-file storage (no external database needed).

   Run:  npm install   then   npm start
   Opens on: http://localhost:3000
============================================================ */

const express = require('express');
const cors = require('cors');
const http = require('http');
const { Server } = require('socket.io');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: '*' } });

app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

/* ---------- tiny JSON-file "database" ---------- */
const DATA_DIR = path.join(__dirname, 'data');
if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR);

function dbFile(name) { return path.join(DATA_DIR, name + '.json'); }
function readDB(name) {
  try { return JSON.parse(fs.readFileSync(dbFile(name), 'utf8')); }
  catch (e) { return []; }
}
function writeDB(name, data) {
  fs.writeFileSync(dbFile(name), JSON.stringify(data, null, 2));
}
['users', 'interests', 'messages'].forEach(n => {
  if (!fs.existsSync(dbFile(n))) writeDB(n, []);
});

function uid(prefix) {
  return prefix + '_' + Date.now().toString(36) + crypto.randomBytes(3).toString('hex');
}

/* Strip password before sending users to the client */
function publicUser(u) {
  const { password, ...rest } = u;
  return rest;
}

/* ============================================================
   AUTH
============================================================ */
app.post('/api/register', (req, res) => {
  const { name, age, gender, city, profession, mobile, password } = req.body;
  if (!name || !age || !gender || !city || !profession || !mobile || !password) {
    return res.status(400).json({ error: 'Sabhi fields bharein.' });
  }
  if (!/^\d{10}$/.test(mobile)) {
    return res.status(400).json({ error: 'Mobile number 10 digit ka hona chahiye.' });
  }
  if (String(password).length < 4) {
    return res.status(400).json({ error: 'Password kam se kam 4 character ka hona chahiye.' });
  }
  const users = readDB('users');
  if (users.some(u => u.mobile === mobile)) {
    return res.status(409).json({ error: 'Yeh mobile number pehle se registered hai. Login karein.' });
  }
  const newUser = {
    id: uid('u'), name, age: +age, gender, city, profession, mobile, password,
    about: '', createdAt: Date.now()
  };
  users.push(newUser);
  writeDB('users', users);
  io.emit('users-updated');
  res.json({ user: publicUser(newUser) });
});

app.post('/api/login', (req, res) => {
  const { mobile, password } = req.body;
  const users = readDB('users');
  const found = users.find(u => u.mobile === mobile && u.password === password);
  if (!found) return res.status(401).json({ error: 'Mobile number ya password galat hai.' });
  res.json({ user: publicUser(found) });
});

/* ============================================================
   USERS
============================================================ */
app.get('/api/users', (req, res) => {
  res.json(readDB('users').map(publicUser));
});

app.put('/api/users/:id', (req, res) => {
  const users = readDB('users');
  const idx = users.findIndex(u => u.id === req.params.id);
  if (idx === -1) return res.status(404).json({ error: 'User nahi mila.' });
  const { name, age, city, profession, about } = req.body;
  if (name !== undefined) users[idx].name = name;
  if (age !== undefined) users[idx].age = +age;
  if (city !== undefined) users[idx].city = city;
  if (profession !== undefined) users[idx].profession = profession;
  if (about !== undefined) users[idx].about = about;
  writeDB('users', users);
  io.emit('users-updated');
  res.json({ user: publicUser(users[idx]) });
});

/* ============================================================
   INTERESTS
============================================================ */
app.get('/api/interests', (req, res) => {
  res.json(readDB('interests'));
});

app.post('/api/interests', (req, res) => {
  const { fromId, toId } = req.body;
  if (!fromId || !toId) return res.status(400).json({ error: 'fromId/toId chahiye.' });
  const interests = readDB('interests');
  const newInterest = { id: uid('int'), fromId, toId, status: 'pending', createdAt: Date.now() };
  interests.push(newInterest);
  writeDB('interests', interests);
  io.emit('interests-updated');
  res.json({ interest: newInterest });
});

app.post('/api/interests/:fromId/accept', (req, res) => {
  const { meId } = req.body; // the person accepting
  const interests = readDB('interests');
  const idx = interests.findIndex(i => i.fromId === req.params.fromId && i.toId === meId);
  if (idx === -1) return res.status(404).json({ error: 'Interest nahi mila.' });
  interests[idx].status = 'connected';
  const mirror = {
    id: uid('int'), fromId: meId, toId: req.params.fromId,
    status: 'connected', createdAt: Date.now(), mirrorOf: interests[idx].id
  };
  interests.push(mirror);
  writeDB('interests', interests);
  io.emit('interests-updated');
  res.json({ ok: true });
});

/* ============================================================
   MESSAGES
============================================================ */
app.get('/api/messages', (req, res) => {
  res.json(readDB('messages'));
});

app.post('/api/messages', (req, res) => {
  const { threadId, fromId, toId, text } = req.body;
  if (!threadId || !fromId || !toId || !text) {
    return res.status(400).json({ error: 'Sabhi fields chahiye.' });
  }
  const messages = readDB('messages');
  const newMsg = { id: uid('msg'), threadId, fromId, toId, text: String(text).slice(0, 2000), createdAt: Date.now() };
  messages.push(newMsg);
  writeDB('messages', messages);
  io.emit('messages-updated', { threadId });
  res.json({ message: newMsg });
});

/* ============================================================
   SOCKET.IO — just used to tell clients "go re-fetch", keeps things simple & reliable
============================================================ */
io.on('connection', (socket) => {
  // no-op; clients just listen for *-updated events broadcast above
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`\n  ShubhMilan backend chal raha hai -> http://localhost:${PORT}\n`);
});
