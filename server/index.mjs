import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const DIST_DIR = path.join(ROOT_DIR, 'dist');

try {
  const envPath = path.join(ROOT_DIR, '.env');
  if (fs.existsSync(envPath) && typeof process.loadEnvFile === 'function') {
    process.loadEnvFile(envPath);
  }
} catch {
  // Optional .env file — ignore read errors.
}

const PORT = Number(process.env.PORT || 8787);
const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(__dirname, 'data'));
const DB_PATH = path.join(DATA_DIR, 'db.json');
const MAX_HISTORY = 120;
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const MAX_BODY_BYTES = 40 * 1024 * 1024;
const MAX_ATTACHMENT_BYTES = 25 * 1024 * 1024;
const UPLOADS_DIR = path.join(DATA_DIR, 'uploads');
const INLINE_ATTACHMENT_MIME = new Set([
  'image/jpeg',
  'image/png',
  'image/gif',
  'image/webp',
  'image/avif',
  'application/pdf',
]);
fs.mkdirSync(UPLOADS_DIR, { recursive: true });
const YANDEX_CLIENT_ID = process.env.YANDEX_CLIENT_ID || '';
const YANDEX_CLIENT_SECRET = process.env.YANDEX_CLIENT_SECRET || '';
const YANDEX_ENABLED = Boolean(YANDEX_CLIENT_ID && YANDEX_CLIENT_SECRET);
const ADMIN_TOKEN = process.env.ADMIN_TOKEN || '';
const ASSISTANT_USER = { id: 'ai-assistant', displayName: 'AI-помощник' };
const SESSION_COOKIE = 'korni_session';

const USER_COLORS = ['#2F5648', '#B9785C', '#6C879B', '#B58E4B', '#9A6D78', '#6E8B74', '#4E7A72', '#B0784F'];

fs.mkdirSync(DATA_DIR, { recursive: true });

function loadDb() {
  try {
    if (fs.existsSync(DB_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(DB_PATH, 'utf8'));
      return {
        users: parsed.users && typeof parsed.users === 'object' ? parsed.users : {},
        sessions: parsed.sessions && typeof parsed.sessions === 'object' ? parsed.sessions : {},
        rooms: parsed.rooms && typeof parsed.rooms === 'object' ? parsed.rooms : {},
        invites: parsed.invites && typeof parsed.invites === 'object' ? parsed.invites : {},
      };
    }
  } catch (err) {
    console.error('Failed to read database, starting fresh:', err);
  }
  return { users: {}, sessions: {}, rooms: {}, invites: {} };
}

const db = loadDb();
Object.values(db.rooms).forEach((room) => {
  if (!room.attachments || typeof room.attachments !== 'object') room.attachments = {};
  if (!room.memberRoles || typeof room.memberRoles !== 'object') room.memberRoles = {};
  if (room.ownerId) room.memberRoles[room.ownerId] = 'owner';
  room.memberIds.forEach((memberId) => {
    if (memberId === room.ownerId) return;
    if (!['owner', 'editor', 'textEditor', 'viewer'].includes(room.memberRoles[memberId])) {
      room.memberRoles[memberId] = 'editor';
    }
  });
});
Object.values(db.invites).forEach((invite) => {
  if (!['editor', 'textEditor', 'viewer'].includes(invite.role)) invite.role = 'editor';
});

function saveDb() {
  const tmpPath = `${DB_PATH}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(db));
  fs.renameSync(tmpPath, DB_PATH);
}

function nowIso() {
  return new Date().toISOString();
}

function cloneJson(value) {
  return JSON.parse(JSON.stringify(value));
}

function colorForId(id) {
  let hash = 0;
  for (let i = 0; i < id.length; i += 1) hash = (hash * 31 + id.charCodeAt(i)) >>> 0;
  return USER_COLORS[hash % USER_COLORS.length];
}

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function publicUser(user) {
  return {
    id: user.id,
    login: user.login,
    displayName: user.displayName,
    provider: user.provider,
    color: user.color,
    avatar: user.avatar || undefined,
  };
}

function sanitizeTree(raw) {
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.people)) {
    throw new HttpError(400, 'Некорректные данные древа');
  }
  const people = raw.people.filter((p) => p && typeof p === 'object' && typeof p.id === 'string');
  const name = typeof raw.name === 'string' && raw.name.trim() ? raw.name.trim() : 'Моё семейное древо';
  const rootId = typeof raw.rootId === 'string' ? raw.rootId : '';
  const xOffsets =
    raw.xOffsets && typeof raw.xOffsets === 'object' && !Array.isArray(raw.xOffsets)
      ? Object.fromEntries(
          Object.entries(raw.xOffsets).filter(([, v]) => typeof v === 'number' && Number.isFinite(v)),
        )
      : undefined;
  const updatedAt = typeof raw.updatedAt === 'string' ? raw.updatedAt : nowIso();
  return {
    version: 1,
    name,
    rootId,
    people,
    ...(xOffsets && Object.keys(xOffsets).length ? { xOffsets } : {}),
    updatedAt,
  };
}

function getRoomOrThrow(roomId) {
  const room = db.rooms[roomId];
  if (!room) throw new HttpError(404, 'Комната не найдена');
  return room;
}

function requireRoomMember(room, user) {
  if (!room.memberIds.includes(user.id)) {
    throw new HttpError(403, 'Нет доступа к этой комнате');
  }
}

function roleOf(room, userId) {
  if (room.ownerId === userId) return 'owner';
  const role = room.memberRoles?.[userId];
  if (role === 'viewer') return 'viewer';
  if (role === 'textEditor') return 'textEditor';
  return 'editor';
}

const TEXT_EDITABLE_PERSON_FIELDS = [
  'firstName',
  'lastName',
  'patronymic',
  'maidenName',
  'gender',
  'birthDate',
  'deathDate',
  'birthPlace',
  'occupation',
  'bio',
];

function ensureCanEditText(room, user) {
  const role = roleOf(room, user.id);
  if (role === 'viewer') {
    throw new HttpError(403, 'Режим только для чтения: у вас нет прав на изменение древа');
  }
  return role;
}

function ensureCanEditStructure(room, user) {
  const role = roleOf(room, user.id);
  if (role === 'viewer') {
    throw new HttpError(403, 'Режим только для чтения: у вас нет прав на изменение древа');
  }
  if (role === 'textEditor') {
    throw new HttpError(403, 'В этом режиме доступно только редактирование сведений существующих людей');
  }
  return role;
}

function treeStructuralSignature(tree) {
  const people = Array.isArray(tree.people) ? tree.people : [];
  return JSON.stringify({
    rootId: tree.rootId || '',
    xOffsets: tree.xOffsets || {},
    people: people
      .map((person) => {
        const rest = { ...person };
        TEXT_EDITABLE_PERSON_FIELDS.forEach((field) => {
          delete rest[field];
        });
        return rest;
      })
      .sort((a, b) => String(a && a.id).localeCompare(String(b && b.id))),
  });
}

function ensureCanUpdateTree(room, user, nextTree) {
  const role = ensureCanEditText(room, user);
  if (role === 'owner' || role === 'editor') return role;
  if (treeStructuralSignature(room.tree) !== treeStructuralSignature(nextTree)) {
    throw new HttpError(
      403,
      'В этом режиме можно редактировать только сведения существующих людей — без добавления, удаления и изменения связей',
    );
  }
  return role;
}

function roomSummary(room, user) {
  return {
    id: room.id,
    name: room.name,
    ownerId: room.ownerId,
    role: roleOf(room, user.id),
    memberCount: room.memberIds.length,
    version: room.version,
    updatedAt: room.updatedAt,
    updatedByName: room.updatedByName || '',
  };
}

function roomForClient(room) {
  const members = room.memberIds
    .map((id) => db.users[id])
    .filter(Boolean)
    .map((user) => ({ ...publicUser(user), role: roleOf(room, user.id) }));
  const invites = Object.values(db.invites)
    .filter((inv) => inv.roomId === room.id)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .map((inv) => ({
      token: inv.token,
      role: inv.role === 'viewer' ? 'viewer' : inv.role === 'textEditor' ? 'textEditor' : 'editor',
      createdBy: inv.createdBy,
      createdByName: inv.createdByName,
      createdAt: inv.createdAt,
    }));
  return {
    id: room.id,
    name: room.name,
    ownerId: room.ownerId,
    version: room.version,
    currentHistoryId: room.currentHistoryId,
    tree: cloneJson(room.tree),
    attachments: cloneJson(room.attachments || {}),
    members,
    invites,
    createdAt: room.createdAt,
    updatedAt: room.updatedAt,
    updatedBy: room.updatedBy || '',
    updatedByName: room.updatedByName || '',
  };
}

function attachmentFilePath(roomId, attachmentId) {
  return path.join(UPLOADS_DIR, roomId, attachmentId);
}

function findAttachment(room, attachmentId) {
  const map = room.attachments || {};
  for (const [personId, list] of Object.entries(map)) {
    if (!Array.isArray(list)) continue;
    const attachment = list.find((item) => item && item.id === attachmentId);
    if (attachment) return { personId, attachment };
  }
  return null;
}

function deleteAttachmentFiles(roomId, attachments) {
  attachments.forEach((attachment) => {
    if (!attachment || !attachment.id) return;
    try {
      fs.unlinkSync(attachmentFilePath(roomId, attachment.id));
    } catch {
      // File may already be missing — nothing to clean up.
    }
  });
}

function clientIdFromRequest(req) {
  const header = req.headers['x-client-id'];
  return typeof header === 'string' && header ? header.slice(0, 100) : null;
}

function sanitizeAttachmentName(raw) {
  const cleaned = String(raw || 'file')
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .trim()
    .slice(0, 200);
  return cleaned || 'file';
}

function trimHistory(room) {
  while (room.history.length > MAX_HISTORY) {
    const removed = room.history.shift();
    if (removed && room.snapshots) delete room.snapshots[removed.id];
  }
}

function recordRoomVersion(room, tree, author, action) {
  const historyId = crypto.randomUUID();
  const createdAt = nowIso();
  room.version += 1;
  room.tree = cloneJson(tree);
  room.name = tree.name || room.name;
  room.updatedAt = createdAt;
  room.updatedBy = author.id;
  room.updatedByName = author.displayName;
  room.currentHistoryId = historyId;
  if (!room.snapshots) room.snapshots = {};
  room.snapshots[historyId] = cloneJson(tree);
  room.history.push({
    id: historyId,
    version: room.version,
    authorId: author.id,
    authorName: author.displayName,
    action: action || 'Изменение древа',
    createdAt,
  });
  // Drop attachments of people that no longer exist in the tree.
  if (room.attachments && typeof room.attachments === 'object') {
    const existingIds = new Set((tree.people || []).map((p) => p && p.id).filter(Boolean));
    Object.keys(room.attachments).forEach((personId) => {
      if (existingIds.has(personId)) return;
      const removed = Array.isArray(room.attachments[personId]) ? room.attachments[personId] : [];
      deleteAttachmentFiles(room.id, removed);
      delete room.attachments[personId];
    });
  }
  trimHistory(room);
}

// ---------- SSE ----------

/** @type {Map<string, Set<{ res: http.ServerResponse, userId: string }>>} */
const roomClients = new Map();

function sendRoomEvent(res, room, clientId = null) {
  try {
    res.write(`event: room-update\ndata: ${JSON.stringify({ room: roomForClient(room), clientId })}\n\n`);
  } catch {
    // Connection is gone; cleanup happens on close.
  }
}

function broadcastRoom(room, clientId = null) {
  const clients = roomClients.get(room.id);
  if (!clients) return;
  clients.forEach((client) => sendRoomEvent(client.res, room, clientId));
}

function disconnectMember(roomId, userId) {
  const clients = roomClients.get(roomId);
  if (!clients) return;
  Array.from(clients).forEach((client) => {
    if (client.userId !== userId) return;
    try {
      client.res.write(`event: member-removed\ndata: ${JSON.stringify({ roomId })}\n\n`);
      client.res.end();
    } catch {
      // ignore
    }
    clients.delete(client);
  });
  if (!clients.size) roomClients.delete(roomId);
}

setInterval(() => {
  roomClients.forEach((clients) => {
    clients.forEach((client) => {
      try {
        client.res.write(': ping\n\n');
      } catch {
        // ignore
      }
    });
  });
}, 25000).unref?.();

// ---------- HTTP helpers ----------

function parseCookies(req) {
  const header = req.headers.cookie || '';
  const result = {};
  header.split(';').forEach((part) => {
    const idx = part.indexOf('=');
    if (idx < 0) return;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) result[key] = decodeURIComponent(val);
  });
  return result;
}

function sessionTokenFromRequest(req) {
  return parseCookies(req)[SESSION_COOKIE] || '';
}

function isSecureRequest(req) {
  return req.socket.encrypted || String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim() === 'https';
}

function sessionCookieHeader(req, token, maxAgeSeconds) {
  const parts = [
    `${SESSION_COOKIE}=${encodeURIComponent(token)}`,
    'HttpOnly',
    'SameSite=Lax',
    'Path=/',
    `Max-Age=${maxAgeSeconds}`,
  ];
  if (isSecureRequest(req)) parts.push('Secure');
  return parts.join('; ');
}

function pruneSessions() {
  const now = Date.now();
  let changed = false;
  Object.entries(db.sessions).forEach(([token, session]) => {
    if (!session || session.expiresAt <= now) {
      delete db.sessions[token];
      changed = true;
    }
  });
  if (changed) saveDb();
}

function currentUser(req) {
  pruneSessions();
  const token = sessionTokenFromRequest(req);
  if (!token) return null;
  const session = db.sessions[token];
  if (!session) return null;
  const user = db.users[session.userId];
  if (!user) return null;
  return user;
}

function createSession(req, res, user) {
  const token = crypto.randomBytes(32).toString('base64url');
  db.sessions[token] = { userId: user.id, expiresAt: Date.now() + SESSION_TTL_MS };
  saveDb();
  res.setHeader('Set-Cookie', sessionCookieHeader(req, token, Math.floor(SESSION_TTL_MS / 1000)));
  return token;
}

function sendJson(res, status, payload, extraHeaders = {}) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Content-Length': Buffer.byteLength(body),
    ...extraHeaders,
  });
  res.end(body);
}

function redirect(res, location, extraHeaders = {}) {
  res.writeHead(302, { Location: location, 'Cache-Control': 'no-store', ...extraHeaders });
  res.end();
}

function readBody(req, limit = MAX_BODY_BYTES) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > limit) {
        reject(new HttpError(413, 'Слишком большой запрос'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

async function readJson(req) {
  const buf = await readBody(req);
  if (!buf.length) return {};
  try {
    const parsed = JSON.parse(buf.toString('utf8'));
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    throw new HttpError(400, 'Некорректный JSON');
  }
}

async function readForm(req) {
  const buf = await readBody(req, 1024 * 1024);
  return new URLSearchParams(buf.toString('utf8'));
}

function getAuthUserOrThrow(req) {
  const user = currentUser(req);
  if (!user) throw new HttpError(401, 'Требуется вход в аккаунт');
  return user;
}

function requireAdmin(req) {
  if (!ADMIN_TOKEN) {
    throw new HttpError(403, 'Админ-доступ не настроен: задайте ADMIN_TOKEN на сервере');
  }
  const header = String(req.headers.authorization || '');
  const token = header.toLowerCase().startsWith('bearer ')
    ? header.slice(7).trim()
    : String(req.headers['x-admin-token'] || '');
  const actual = Buffer.from(token);
  const expected = Buffer.from(ADMIN_TOKEN);
  if (actual.length !== expected.length || !crypto.timingSafeEqual(actual, expected)) {
    throw new HttpError(401, 'Неверный админ-токен');
  }
}

function hashPassword(password, salt) {
  return crypto.scryptSync(password, salt, 64).toString('hex');
}

function verifyPassword(password, user) {
  if (!user || !user.passwordHash || !user.passwordSalt) return false;
  const expected = Buffer.from(user.passwordHash, 'hex');
  const actual = Buffer.from(hashPassword(password, user.passwordSalt), 'hex');
  return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
}

function normalizeLogin(value) {
  return String(value || '').trim().toLowerCase();
}

function safeReturnTo(value) {
  if (typeof value !== 'string' || !value.startsWith('/') || value.startsWith('//')) return '/';
  return value;
}

function yandexRedirectUri(req) {
  const publicUrl = (process.env.PUBLIC_URL || '').trim();
  if (publicUrl) {
    try {
      return new URL('/api/auth/yandex/callback', publicUrl).toString();
    } catch {
      // fall through to request-derived URL
    }
  }
  const proto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim() || (isSecureRequest(req) ? 'https' : 'http');
  const host = req.headers.host || `localhost:${PORT}`;
  return `${proto}://${host}/api/auth/yandex/callback`;
}

// status -> { returnTo, expiresAt }
const oauthStates = new Map();

function pruneOauthStates() {
  const now = Date.now();
  oauthStates.forEach((value, key) => {
    if (value.expiresAt <= now) oauthStates.delete(key);
  });
}

// ---------- Static files ----------

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
};

function serveStatic(req, res, pathname) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405);
    res.end();
    return;
  }
  let decoded;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    res.writeHead(400);
    res.end();
    return;
  }
  const rel = decoded.replace(/^\/+/, '');
  let filePath = path.resolve(DIST_DIR, rel || 'index.html');
  if (!filePath.startsWith(DIST_DIR + path.sep) && filePath !== DIST_DIR) {
    res.writeHead(403);
    res.end();
    return;
  }
  if (decoded === '/' || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    // SPA fallback for client-side routes such as /invite/<token>.
    filePath = path.join(DIST_DIR, 'index.html');
  }
  if (!fs.existsSync(filePath)) {
    const body = 'Frontend is not built yet. Run "npm run build" or use "npm run dev".';
    res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end(body);
    return;
  }
  const ext = path.extname(filePath).toLowerCase();
  const stat = fs.statSync(filePath);
  res.writeHead(200, {
    'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
    'Content-Length': stat.size,
    'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=3600',
  });
  if (req.method === 'HEAD') res.end();
  else fs.createReadStream(filePath).pipe(res);
}

// ---------- API handlers ----------

async function handleApi(req, res, url) {
  const method = req.method || 'GET';
  const pathname = url.pathname;
  const segments = pathname
    .split('/')
    .filter(Boolean)
    .map((s) => {
      try {
        return decodeURIComponent(s);
      } catch {
        return s;
      }
    });

  // /api/admin/* — token-protected access for the AI assistant / maintenance.
  if (segments[1] === 'admin') {
    requireAdmin(req);

    // GET /api/admin/rooms
    if (method === 'GET' && segments.length === 3 && segments[2] === 'rooms') {
      const rooms = Object.values(db.rooms)
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
        .map((room) => {
          const owner = db.users[room.ownerId];
          return {
            id: room.id,
            name: room.name,
            ownerId: room.ownerId,
            ownerName: owner ? owner.displayName : '',
            memberCount: room.memberIds.length,
            peopleCount: Array.isArray(room.tree.people) ? room.tree.people.length : 0,
            version: room.version,
            updatedAt: room.updatedAt,
            updatedByName: room.updatedByName || '',
          };
        });
      sendJson(res, 200, { rooms });
      return;
    }

    if (segments[2] === 'rooms' && segments[3]) {
      const roomId = segments[3];
      const room = db.rooms[roomId];
      if (!room) throw new HttpError(404, 'Комната не найдена');
      const sub = segments[4];

      // GET /api/admin/rooms/:roomId
      if (method === 'GET' && !sub) {
        sendJson(res, 200, { room: roomForClient(room) });
        return;
      }

      // DELETE /api/admin/rooms/:roomId/members/:userId
      if (method === 'DELETE' && sub === 'members' && segments.length === 6) {
        const memberId = segments[5];
        if (memberId === room.ownerId) throw new HttpError(400, 'Нельзя удалить владельца комнаты');
        if (!room.memberIds.includes(memberId)) throw new HttpError(404, 'Участник не найден');
        room.memberIds = room.memberIds.filter((id) => id !== memberId);
        if (room.memberRoles) delete room.memberRoles[memberId];
        saveDb();
        disconnectMember(room.id, memberId);
        broadcastRoom(room);
        sendJson(res, 200, { room: roomForClient(room) });
        return;
      }

      // PUT /api/admin/rooms/:roomId/tree
      if (method === 'PUT' && sub === 'tree' && segments.length === 5) {
        const body = await readJson(req);
        const nextTree = sanitizeTree(body.tree);
        const action =
          typeof body.action === 'string' && body.action.trim()
            ? body.action.trim().slice(0, 200)
            : 'Изменение от AI-помощника';
        recordRoomVersion(room, nextTree, ASSISTANT_USER, action);
        saveDb();
        broadcastRoom(room, null);
        const lastEntry = room.history[room.history.length - 1] || null;
        sendJson(res, 200, { room: roomForClient(room), historyEntry: lastEntry });
        return;
      }
    }

    throw new HttpError(404, 'Метод админ-API не найден');
  }

  // /api/health
  if (method === 'GET' && pathname === '/api/health') {
    sendJson(res, 200, { ok: true, yandexEnabled: YANDEX_ENABLED, adminEnabled: Boolean(ADMIN_TOKEN) });
    return;
  }

  // /api/auth/me
  if (method === 'GET' && pathname === '/api/auth/me') {
    const user = currentUser(req);
    sendJson(res, 200, { user: user ? publicUser(user) : null, yandexEnabled: YANDEX_ENABLED });
    return;
  }

  // /api/auth/register
  if (method === 'POST' && pathname === '/api/auth/register') {
    const body = await readJson(req);
    const login = String(body.login || '').trim();
    const loginLower = normalizeLogin(login);
    const displayName = String(body.displayName || '').trim() || login;
    const password = String(body.password || '');
    if (loginLower.length < 2 || loginLower.length > 80) {
      throw new HttpError(400, 'Логин должен быть от 2 до 80 символов');
    }
    if (password.length < 6) {
      throw new HttpError(400, 'Пароль должен быть не короче 6 символов');
    }
    const exists = Object.values(db.users).some((u) => u.loginLower === loginLower);
    if (exists) throw new HttpError(409, 'Пользователь с таким логином уже существует');
    const id = `u_${crypto.randomUUID()}`;
    const salt = crypto.randomBytes(16).toString('hex');
    const user = {
      id,
      login,
      loginLower,
      displayName: displayName.slice(0, 80),
      provider: 'password',
      passwordSalt: salt,
      passwordHash: hashPassword(password, salt),
      color: colorForId(id),
      createdAt: nowIso(),
    };
    db.users[id] = user;
    saveDb();
    createSession(req, res, user);
    sendJson(res, 201, { user: publicUser(user), yandexEnabled: YANDEX_ENABLED });
    return;
  }

  // /api/auth/login
  if (method === 'POST' && pathname === '/api/auth/login') {
    const body = await readJson(req);
    const loginLower = normalizeLogin(body.login);
    const password = String(body.password || '');
    const user = Object.values(db.users).find((u) => u.loginLower === loginLower);
    if (!user) throw new HttpError(401, 'Неверный логин или пароль');
    if (user.provider === 'yandex' && !user.passwordHash) {
      throw new HttpError(400, 'Этот аккаунт создан через Яндекс ID — войдите кнопкой «Яндекс ID»');
    }
    if (!verifyPassword(password, user)) throw new HttpError(401, 'Неверный логин или пароль');
    createSession(req, res, user);
    sendJson(res, 200, { user: publicUser(user), yandexEnabled: YANDEX_ENABLED });
    return;
  }

  // /api/auth/logout
  if (method === 'POST' && pathname === '/api/auth/logout') {
    const token = sessionTokenFromRequest(req);
    if (token && db.sessions[token]) {
      delete db.sessions[token];
      saveDb();
    }
    res.setHeader('Set-Cookie', sessionCookieHeader(req, '', 0));
    sendJson(res, 200, { ok: true });
    return;
  }

  // /api/auth/yandex/start
  if (method === 'GET' && pathname === '/api/auth/yandex/start') {
    if (!YANDEX_ENABLED) {
      redirect(res, '/?auth_error=yandex_not_configured');
      return;
    }
    pruneOauthStates();
    const state = crypto.randomBytes(18).toString('base64url');
    const returnTo = safeReturnTo(url.searchParams.get('returnTo') || '/');
    oauthStates.set(state, { returnTo, expiresAt: Date.now() + 10 * 60 * 1000 });
    const redirectUri = yandexRedirectUri(req);
    console.log(`[Yandex OAuth] redirect_uri = ${redirectUri}`);
    const authUrl = new URL('https://oauth.yandex.ru/authorize');
    authUrl.searchParams.set('response_type', 'code');
    authUrl.searchParams.set('client_id', YANDEX_CLIENT_ID);
    authUrl.searchParams.set('redirect_uri', redirectUri);
    authUrl.searchParams.set('state', state);
    redirect(res, authUrl.toString());
    return;
  }

  // /api/auth/yandex/callback
  if (method === 'GET' && pathname === '/api/auth/yandex/callback') {
    if (!YANDEX_ENABLED) {
      redirect(res, '/?auth_error=yandex_not_configured');
      return;
    }
    pruneOauthStates();
    const state = url.searchParams.get('state') || '';
    const stateData = oauthStates.get(state);
    oauthStates.delete(state);
    const returnTo = stateData ? stateData.returnTo : '/';
    const code = url.searchParams.get('code') || '';
    if (!stateData || !code) {
      redirect(res, `${returnTo}${returnTo.includes('?') ? '&' : '?'}auth_error=yandex_failed`);
      return;
    }
    try {
      const redirectUri = yandexRedirectUri(req);
      const tokenRes = await fetch('https://oauth.yandex.ru/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          grant_type: 'authorization_code',
          code,
          client_id: YANDEX_CLIENT_ID,
          client_secret: YANDEX_CLIENT_SECRET,
          redirect_uri: redirectUri,
        }),
      });
      if (!tokenRes.ok) {
        const text = await tokenRes.text().catch(() => '');
        console.error('Yandex token exchange failed:', tokenRes.status, text.slice(0, 300));
        redirect(res, `${returnTo}${returnTo.includes('?') ? '&' : '?'}auth_error=yandex_token`);
        return;
      }
      const tokenJson = await tokenRes.json();
      const accessToken = tokenJson.access_token;
      if (!accessToken) {
        redirect(res, `${returnTo}${returnTo.includes('?') ? '&' : '?'}auth_error=yandex_token`);
        return;
      }
      const infoRes = await fetch('https://login.yandex.ru/info?format=json', {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      if (!infoRes.ok) {
        redirect(res, `${returnTo}${returnTo.includes('?') ? '&' : '?'}auth_error=yandex_info`);
        return;
      }
      const info = await infoRes.json();
      const yandexId = String(info.id || '');
      if (!yandexId) {
        redirect(res, `${returnTo}${returnTo.includes('?') ? '&' : '?'}auth_error=yandex_info`);
        return;
      }
      let user = Object.values(db.users).find((u) => u.yandexId === yandexId);
      if (!user) {
        const id = `u_${crypto.randomUUID()}`;
        let login = String(info.login || info.default_email || `yandex_${yandexId}`).trim();
        const loginLower = normalizeLogin(login);
        if (Object.values(db.users).some((u) => u.loginLower === loginLower)) {
          login = `${login}_${yandexId.slice(-4)}`;
        }
        const avatar =
          info.is_avatar_empty === false && info.default_avatar_id
            ? `https://avatars.yandex.net/get-yapic/${info.default_avatar_id}/islands-200`
            : undefined;
        user = {
          id,
          login,
          loginLower: normalizeLogin(login),
          displayName: String(info.display_name || info.real_name || info.login || login).trim().slice(0, 80) || login,
          provider: 'yandex',
          yandexId,
          avatar,
          color: colorForId(id),
          createdAt: nowIso(),
        };
        db.users[id] = user;
        saveDb();
      } else if (info.display_name || info.real_name) {
        user.displayName = String(info.display_name || info.real_name).trim().slice(0, 80) || user.displayName;
        if (info.is_avatar_empty === false && info.default_avatar_id) {
          user.avatar = `https://avatars.yandex.net/get-yapic/${info.default_avatar_id}/islands-200`;
        }
        saveDb();
      }
      createSession(req, res, user);
      redirect(res, returnTo);
    } catch (err) {
      console.error('Yandex OAuth failed:', err);
      redirect(res, `${returnTo}${returnTo.includes('?') ? '&' : '?'}auth_error=yandex_failed`);
    }
    return;
  }

  // /api/invites/:token (public info)
  if (method === 'GET' && segments[1] === 'invites' && segments.length === 3) {
    const token = segments[2];
    const invite = db.invites[token];
    const room = invite ? db.rooms[invite.roomId] : null;
    if (!invite || !room) throw new HttpError(404, 'Приглашение не найдено или отозвано');
    sendJson(res, 200, {
      valid: true,
      roomName: room.name,
      role: invite.role === 'viewer' ? 'viewer' : invite.role === 'textEditor' ? 'textEditor' : 'editor',
    });
    return;
  }

  // /api/invites/:token/accept
  if (method === 'POST' && segments[1] === 'invites' && segments.length === 4 && segments[3] === 'accept') {
    const user = getAuthUserOrThrow(req);
    const token = segments[2];
    const invite = db.invites[token];
    const room = invite ? db.rooms[invite.roomId] : null;
    if (!invite || !room) throw new HttpError(404, 'Приглашение не найдено или отозвано');
    const inviteRole = invite.role === 'viewer' ? 'viewer' : invite.role === 'textEditor' ? 'textEditor' : 'editor';
    if (!room.memberIds.includes(user.id)) {
      room.memberIds.push(user.id);
      if (!room.memberRoles || typeof room.memberRoles !== 'object') room.memberRoles = {};
      room.memberRoles[user.id] = inviteRole;
      saveDb();
      broadcastRoom(room);
    } else if (
      inviteRole !== 'viewer' &&
      room.ownerId !== user.id &&
      roleOf(room, user.id) === 'viewer'
    ) {
      // A non-viewer invite upgrades an existing read-only member, but never downgrades an editor.
      if (!room.memberRoles || typeof room.memberRoles !== 'object') room.memberRoles = {};
      room.memberRoles[user.id] = inviteRole;
      saveDb();
      broadcastRoom(room);
    }
    sendJson(res, 200, { room: roomForClient(room) });
    return;
  }

  // /api/rooms (list)
  if (method === 'GET' && pathname === '/api/rooms') {
    const user = getAuthUserOrThrow(req);
    const rooms = Object.values(db.rooms)
      .filter((room) => room.memberIds.includes(user.id))
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .map((room) => roomSummary(room, user));
    sendJson(res, 200, { rooms });
    return;
  }

  // /api/rooms (create)
  if (method === 'POST' && pathname === '/api/rooms') {
    const user = getAuthUserOrThrow(req);
    const body = await readJson(req);
    const nameRaw = String(body.name || '').trim();
    const tree = sanitizeTree(body.tree || { version: 1, name: nameRaw || 'Моё семейное древо', rootId: '', people: [] });
    if (nameRaw) tree.name = nameRaw.slice(0, 120);
    if (!tree.name) tree.name = 'Моё семейное древо';
    const id = `r_${crypto.randomBytes(9).toString('base64url')}`;
    const createdAt = nowIso();
    const historyId = crypto.randomUUID();
    const room = {
      id,
      name: tree.name,
      ownerId: user.id,
      memberIds: [user.id],
      memberRoles: { [user.id]: 'owner' },
      tree: cloneJson(tree),
      attachments: {},
      version: 1,
      currentHistoryId: historyId,
      createdAt,
      updatedAt: createdAt,
      updatedBy: user.id,
      updatedByName: user.displayName,
      history: [
        {
          id: historyId,
          version: 1,
          authorId: user.id,
          authorName: user.displayName,
          action: 'Комната создана',
          createdAt,
        },
      ],
      snapshots: { [historyId]: cloneJson(tree) },
    };
    db.rooms[id] = room;
    saveDb();
    sendJson(res, 201, { room: roomForClient(room), summary: roomSummary(room, user) });
    return;
  }

  // /api/rooms/:roomId ...
  if (segments[1] === 'rooms' && segments[2]) {
    const roomId = segments[2];
    const room = getRoomOrThrow(roomId);
    const sub = segments[3];

    // GET /api/rooms/:roomId/events (SSE)
    if (method === 'GET' && sub === 'events') {
      const user = currentUser(req);
      if (!user) throw new HttpError(401, 'Требуется вход в аккаунт');
      requireRoomMember(room, user);
      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no',
      });
      res.write('retry: 3000\n\n');
      sendRoomEvent(res, room, null);
      let set = roomClients.get(roomId);
      if (!set) {
        set = new Set();
        roomClients.set(roomId, set);
      }
      const client = { res, userId: user.id };
      set.add(client);
      const cleanup = () => {
        const current = roomClients.get(roomId);
        if (!current) return;
        current.delete(client);
        if (!current.size) roomClients.delete(roomId);
      };
      req.on('close', cleanup);
      res.on('error', cleanup);
      return;
    }

    const user = getAuthUserOrThrow(req);
    requireRoomMember(room, user);

    // PATCH /api/rooms/:roomId/members/:userId — owner changes a member's role (editor/viewer)
    if (method === 'PATCH' && sub === 'members' && segments.length === 5) {
      if (room.ownerId !== user.id) throw new HttpError(403, 'Менять роли участников может только владелец комнаты');
      const memberId = segments[4];
      if (memberId === room.ownerId) throw new HttpError(400, 'Нельзя изменить роль владельца комнаты');
      if (!room.memberIds.includes(memberId)) throw new HttpError(404, 'Участник не найден');
      const body = await readJson(req);
      const nextRole =
        body.role === 'viewer'
          ? 'viewer'
          : body.role === 'textEditor'
            ? 'textEditor'
            : body.role === 'editor'
              ? 'editor'
              : null;
      if (!nextRole) throw new HttpError(400, 'Роль должна быть editor, textEditor или viewer');
      if (!room.memberRoles || typeof room.memberRoles !== 'object') room.memberRoles = {};
      room.memberRoles[memberId] = nextRole;
      saveDb();
      broadcastRoom(room);
      sendJson(res, 200, { room: roomForClient(room) });
      return;
    }

    // DELETE /api/rooms/:roomId/members/:userId — owner removes a participant from the room
    if (method === 'DELETE' && sub === 'members' && segments.length === 5) {
      if (room.ownerId !== user.id) {
        throw new HttpError(403, 'Удалять участников может только владелец комнаты');
      }
      const memberId = segments[4];
      if (memberId === room.ownerId) throw new HttpError(400, 'Нельзя удалить владельца комнаты');
      if (!room.memberIds.includes(memberId)) throw new HttpError(404, 'Участник не найден');
      room.memberIds = room.memberIds.filter((id) => id !== memberId);
      if (room.memberRoles) delete room.memberRoles[memberId];
      saveDb();
      disconnectMember(room.id, memberId);
      broadcastRoom(room);
      sendJson(res, 200, { room: roomForClient(room) });
      return;
    }

    // GET /api/rooms/:roomId/attachments/:attachmentId
    if (method === 'GET' && sub === 'attachments' && segments.length === 5) {
      const attachmentId = segments[4];
      const found = findAttachment(room, attachmentId);
      if (!found) throw new HttpError(404, 'Вложение не найдено');
      const filePath = attachmentFilePath(room.id, attachmentId);
      if (!fs.existsSync(filePath)) throw new HttpError(404, 'Файл вложения не найден на диске');
      const attachment = found.attachment;
      const stat = fs.statSync(filePath);
      const inline = INLINE_ATTACHMENT_MIME.has(attachment.mimeType);
      const forceDownload = url.searchParams.get('download') === '1' || !inline;
      const encodedName = encodeURIComponent(attachment.name || 'file');
      res.writeHead(200, {
        'Content-Type': attachment.mimeType || 'application/octet-stream',
        'Content-Length': stat.size,
        'Content-Disposition': `${forceDownload ? 'attachment' : 'inline'}; filename="attachment"; filename*=UTF-8''${encodedName}`,
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'private, max-age=3600',
      });
      fs.createReadStream(filePath).pipe(res);
      return;
    }

    // POST /api/rooms/:roomId/people/:personId/attachments
    if (method === 'POST' && sub === 'people' && segments.length === 6 && segments[5] === 'attachments') {
      ensureCanEditStructure(room, user);
      const personId = segments[4];
      const personExists =
        Array.isArray(room.tree.people) && room.tree.people.some((p) => p && p.id === personId);
      if (!personExists) throw new HttpError(404, 'Человек не найден в древе');
      const name = sanitizeAttachmentName(url.searchParams.get('name') || 'file');
      const mimeType =
        String(req.headers['content-type'] || 'application/octet-stream')
          .split(';')[0]
          .trim()
          .toLowerCase() || 'application/octet-stream';
      const data = await readBody(req, MAX_ATTACHMENT_BYTES);
      if (!data.length) throw new HttpError(400, 'Файл пустой');
      const attachment = {
        id: `att_${crypto.randomUUID()}`,
        name,
        mimeType,
        size: data.length,
        uploadedAt: nowIso(),
        uploadedBy: user.id,
        uploadedByName: user.displayName,
      };
      fs.mkdirSync(path.join(UPLOADS_DIR, room.id), { recursive: true });
      fs.writeFileSync(attachmentFilePath(room.id, attachment.id), data);
      if (!room.attachments || typeof room.attachments !== 'object') room.attachments = {};
      if (!Array.isArray(room.attachments[personId])) room.attachments[personId] = [];
      room.attachments[personId].push(attachment);
      saveDb();
      broadcastRoom(room, clientIdFromRequest(req));
      sendJson(res, 201, { attachment, room: roomForClient(room) });
      return;
    }

    // DELETE /api/rooms/:roomId/people/:personId/attachments/:attachmentId
    if (
      method === 'DELETE' &&
      sub === 'people' &&
      segments.length === 7 &&
      segments[5] === 'attachments'
    ) {
      ensureCanEditStructure(room, user);
      const personId = segments[4];
      const attachmentId = segments[6];
      const list = room.attachments?.[personId];
      if (!Array.isArray(list)) throw new HttpError(404, 'Вложение не найдено');
      const index = list.findIndex((item) => item && item.id === attachmentId);
      if (index < 0) throw new HttpError(404, 'Вложение не найдено');
      const [removed] = list.splice(index, 1);
      if (!list.length) delete room.attachments[personId];
      deleteAttachmentFiles(room.id, [removed]);
      saveDb();
      broadcastRoom(room, clientIdFromRequest(req));
      sendJson(res, 200, { room: roomForClient(room) });
      return;
    }

    // GET /api/rooms/:roomId
    if (method === 'GET' && !sub) {
      sendJson(res, 200, { room: roomForClient(room) });
      return;
    }

    // PUT /api/rooms/:roomId/tree
    if (method === 'PUT' && sub === 'tree') {
      ensureCanEditText(room, user);
      const body = await readJson(req);
      const nextTree = sanitizeTree(body.tree);
      ensureCanUpdateTree(room, user, nextTree);
      const action =
        typeof body.action === 'string' && body.action.trim()
          ? body.action.trim().slice(0, 200)
          : 'Изменение древа';
      const clientId = typeof body.clientId === 'string' ? body.clientId.slice(0, 100) : null;
      recordRoomVersion(room, nextTree, user, action);
      saveDb();
      broadcastRoom(room, clientId);
      sendJson(res, 200, { room: roomForClient(room) });
      return;
    }

    // GET /api/rooms/:roomId/history
    if (method === 'GET' && sub === 'history' && segments.length === 4) {
      const entries = room.history
        .slice()
        .reverse()
        .map((entry) => ({ ...entry, isCurrent: entry.id === room.currentHistoryId }));
      sendJson(res, 200, { entries, currentVersion: room.version });
      return;
    }

    // POST /api/rooms/:roomId/history/:historyId/restore
    if (method === 'POST' && sub === 'history' && segments.length === 6 && segments[5] === 'restore') {
      ensureCanEditStructure(room, user);
      const historyId = segments[4];
      const entry = room.history.find((h) => h.id === historyId);
      if (!entry) throw new HttpError(404, 'Версия не найдена в истории');
      const snapshot = room.snapshots?.[historyId];
      if (!snapshot) throw new HttpError(404, 'Снимок версии не найден');
      const body = await readJson(req).catch(() => ({}));
      const clientId = typeof body.clientId === 'string' ? body.clientId.slice(0, 100) : null;
      const restoredTree = sanitizeTree(cloneJson(snapshot));
      recordRoomVersion(room, restoredTree, user, `Откат к версии ${entry.version} (${entry.action})`);
      saveDb();
      broadcastRoom(room, clientId);
      sendJson(res, 200, { room: roomForClient(room), restoredFrom: entry.version });
      return;
    }

    // POST /api/rooms/:roomId/invites
    if (method === 'POST' && sub === 'invites' && segments.length === 4) {
      ensureCanEditStructure(room, user);
      const body = await readJson(req).catch(() => ({}));
      const role =
        body.role === 'viewer' ? 'viewer' : body.role === 'textEditor' ? 'textEditor' : 'editor';
      const token = crypto.randomBytes(18).toString('base64url');
      db.invites[token] = {
        token,
        roomId: room.id,
        role,
        createdBy: user.id,
        createdByName: user.displayName,
        createdAt: nowIso(),
      };
      saveDb();
      broadcastRoom(room);
      sendJson(res, 201, { invite: db.invites[token], room: roomForClient(room) });
      return;
    }

    // DELETE /api/rooms/:roomId/invites/:token
    if (method === 'DELETE' && sub === 'invites' && segments.length === 5) {
      ensureCanEditStructure(room, user);
      const token = segments[4];
      const invite = db.invites[token];
      if (!invite || invite.roomId !== room.id) throw new HttpError(404, 'Приглашение не найдено');
      delete db.invites[token];
      saveDb();
      broadcastRoom(room);
      sendJson(res, 200, { room: roomForClient(room) });
      return;
    }
  }

  throw new HttpError(404, 'Метод API не найден');
}

const requestHandler = async (req, res) => {
  try {
    const url = new URL(req.url || '/', 'http://localhost');
    if (url.pathname.startsWith('/api/')) {
      await handleApi(req, res, url);
      return;
    }
    serveStatic(req, res, url.pathname);
  } catch (err) {
    if (res.headersSent) {
      try {
        res.end();
      } catch {
        // ignore
      }
      return;
    }
    if (err instanceof HttpError) {
      sendJson(res, err.status, { error: err.message });
    } else {
      console.error('Unhandled server error:', err);
      sendJson(res, 500, { error: 'Внутренняя ошибка сервера' });
    }
  }
};

// Railway can inject its own PORT while the public domain targets another port.
// Listening on both the configured PORT and 8787 makes routing resilient to that.
const DEFAULT_PORT = 8787;
const listenPorts = Array.from(
  new Set([PORT, DEFAULT_PORT].filter((p) => Number.isInteger(p) && p > 0 && p < 65536)),
);

console.log(`Data dir:  ${DATA_DIR}`);
console.log(`Data file: ${DB_PATH}`);
console.log(
  `Loaded DB: ${Object.keys(db.users).length} users, ${Object.keys(db.rooms).length} rooms, ${Object.keys(db.invites).length} invites`,
);
console.log(
  `Yandex OAuth: ${YANDEX_ENABLED ? 'enabled' : 'not configured (set YANDEX_CLIENT_ID and YANDEX_CLIENT_SECRET)'}`,
);

if (process.env.NODE_ENV === 'production') {
  try {
    const dataDev = fs.statSync(DATA_DIR).dev;
    const parentDev = fs.statSync(path.dirname(DATA_DIR)).dev;
    if (dataDev === parentDev) {
      console.warn(
        `WARNING: DATA_DIR (${DATA_DIR}) is on the same filesystem as the container. ` +
          `Mount a Railway Volume at ${DATA_DIR} and keep DATA_DIR=${DATA_DIR} so users and rooms survive redeploys.`,
      );
    }
  } catch {
    // Diagnostics are best-effort only.
  }
}

listenPorts.forEach((port) => {
  const server = http.createServer(requestHandler);
  server.on('error', (err) => {
    console.error(`Server on port ${port} failed:`, err.message);
  });
  server.listen(port, '0.0.0.0', () => {
    console.log(`Korni server listening on http://0.0.0.0:${port}`);
  });
});
