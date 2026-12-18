/*
 * «Премио» — защита админ-панели: scrypt-хеш пароля, сессии в памяти,
 * CSRF-токены и ограничение попыток входа. Никаких паролей в открытом виде.
 */
'use strict';

const crypto = require('crypto');
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const { ensureDir, atomicWrite, backupDaily, createQueue } = require('./files');

const SCRYPT = { N: 16384, r: 8, p: 1, keylen: 64 };
const SESSION_TTL_MS = 12 * 60 * 60 * 1000;
const MAX_SESSIONS = 20;
const MAX_FAILURES = 5;
const FAIL_WINDOW_MS = 15 * 60 * 1000;
const BLOCK_MS = 15 * 60 * 1000;

function httpError(status, message) {
  const error = new Error(message);
  error.status = status;
  return error;
}

function deriveKey(password, salt, params) {
  return new Promise((resolve, reject) => {
    crypto.scrypt(String(password), salt, params.keylen, {
      N: params.N,
      r: params.r,
      p: params.p,
      maxmem: 128 * 1024 * 1024
    }, (error, key) => (error ? reject(error) : resolve(key)));
  });
}

function parseHash(text) {
  const parts = String(text || '').trim().split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') return null;
  const N = Number(parts[1]);
  const r = Number(parts[2]);
  const p = Number(parts[3]);
  if (!Number.isInteger(N) || !Number.isInteger(r) || !Number.isInteger(p)) return null;
  if (N < 1024 || N > 1048576 || r < 1 || r > 32 || p < 1 || p > 16) return null;
  if (!/^[A-Za-z0-9_-]+$/.test(parts[4]) || !/^[A-Za-z0-9_-]+$/.test(parts[5])) return null;
  const salt = Buffer.from(parts[4], 'base64url');
  const hash = Buffer.from(parts[5], 'base64url');
  if (salt.length < 16 || hash.length < 16) return null;
  return { N, r, p, salt, hash };
}

async function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const key = await deriveKey(password, salt, SCRYPT);
  return 'scrypt$' + SCRYPT.N + '$' + SCRYPT.r + '$' + SCRYPT.p + '$' + salt.toString('base64url') + '$' + key.toString('base64url');
}

async function verifyPassword(password, stored) {
  const parsed = parseHash(stored);
  if (!parsed) return false;
  const key = await deriveKey(password, parsed.salt, {
    N: parsed.N, r: parsed.r, p: parsed.p, keylen: parsed.hash.length
  });
  return key.length === parsed.hash.length && crypto.timingSafeEqual(key, parsed.hash);
}

function tokenKey(token) {
  return crypto.createHash('sha256').update(String(token)).digest('base64url');
}

function createAdmin(options) {
  const dataDir = options.dataDir;
  const env = options.env || {};
  const file = path.join(dataDir, 'admin.json');
  const backupDir = path.join(dataDir, 'backups');
  const enqueue = createQueue();

  let passwordHash = null;
  let updatedAt = '';
  const sessions = new Map();
  const loginAttempts = new Map();

  async function writeAdmin() {
    const payload = { version: 1, passwordHash, updatedAt };
    await backupDaily(file, backupDir, 'admin', 10);
    await atomicWrite(file, JSON.stringify(payload, null, 2) + '\n');
  }

  async function init() {
    await ensureDir(dataDir);
    let loaded = false;

    if (fs.existsSync(file)) {
      try {
        const parsed = JSON.parse(await fsp.readFile(file, 'utf8'));
        if (!parseHash(parsed && parsed.passwordHash)) throw new Error('хеш пароля отсутствует или повреждён');
        passwordHash = parsed.passwordHash;
        updatedAt = typeof parsed.updatedAt === 'string' ? parsed.updatedAt : '';
        loaded = true;
      } catch (error) {
        console.error('[admin] data/admin.json повреждён:', error.message);
      }
    }

    if (!loaded) {
      const envHash = String(env.ADMIN_PASSWORD_HASH || '').trim();
      const envPassword = String(env.ADMIN_PASSWORD || '');
      if (envHash && parseHash(envHash)) {
        passwordHash = envHash;
        updatedAt = new Date().toISOString();
        try { await writeAdmin(); } catch (error) { console.error('[admin] не удалось сохранить data/admin.json:', error.message); }
        console.log('[admin] пароль администратора загружен из ADMIN_PASSWORD_HASH (scrypt).');
      } else if (envPassword) {
        if (envPassword.length < 8) {
          console.error('[admin] ADMIN_PASSWORD короче 8 символов — панель отключена. Задайте пароль командой npm run admin:setup.');
        } else {
          passwordHash = await hashPassword(envPassword);
          updatedAt = new Date().toISOString();
          try { await writeAdmin(); } catch (error) { console.error('[admin] не удалось сохранить data/admin.json:', error.message); }
          console.log('[admin] пароль администратора инициализирован из ADMIN_PASSWORD и сохранён как scrypt-хеш. Эту строку из .env можно удалить.');
        }
      } else {
        console.warn('[admin] пароль администратора не задан — выполните: npm run admin:setup');
      }
    }

    return api;
  }

  function pruneSessions() {
    const now = Date.now();
    for (const [key, session] of sessions) {
      if (session.expiresAt <= now) sessions.delete(key);
    }
  }

  function createSession() {
    pruneSessions();
    if (sessions.size >= MAX_SESSIONS) {
      let oldestKey = null;
      let oldest = Infinity;
      for (const [key, session] of sessions) {
        if (session.createdAt < oldest) { oldest = session.createdAt; oldestKey = key; }
      }
      if (oldestKey) sessions.delete(oldestKey);
    }
    const token = crypto.randomBytes(32).toString('base64url');
    const csrfToken = crypto.randomBytes(24).toString('base64url');
    const now = Date.now();
    const session = { csrfToken, createdAt: now, expiresAt: now + SESSION_TTL_MS };
    sessions.set(tokenKey(token), session);
    return { token, csrfToken, expiresAt: session.expiresAt };
  }

  function getSession(token) {
    if (!token) return null;
    const key = tokenKey(token);
    const session = sessions.get(key);
    if (!session) return null;
    if (session.expiresAt <= Date.now()) {
      sessions.delete(key);
      return null;
    }
    return session;
  }

  function destroySession(token) {
    if (token) sessions.delete(tokenKey(token));
  }

  function destroyAllSessions() {
    sessions.clear();
  }

  function csrfMatches(session, token) {
    if (!session || typeof token !== 'string' || !token) return false;
    const expected = Buffer.from(session.csrfToken);
    const given = Buffer.from(token);
    return expected.length === given.length && crypto.timingSafeEqual(expected, given);
  }

  function pruneAttempts() {
    const now = Date.now();
    if (loginAttempts.size < 1000) return;
    for (const [ip, attempt] of loginAttempts) {
      const blocked = attempt.blockedUntil && attempt.blockedUntil > now;
      if (!blocked && now - attempt.firstAt > FAIL_WINDOW_MS) loginAttempts.delete(ip);
    }
  }

  function loginBlockedMs(ip) {
    const attempt = loginAttempts.get(ip);
    if (!attempt) return 0;
    const now = Date.now();
    if (attempt.blockedUntil && attempt.blockedUntil > now) return attempt.blockedUntil - now;
    if (attempt.blockedUntil && attempt.blockedUntil <= now) {
      loginAttempts.delete(ip);
      return 0;
    }
    if (now - attempt.firstAt > FAIL_WINDOW_MS) {
      loginAttempts.delete(ip);
      return 0;
    }
    return 0;
  }

  function recordLoginFailure(ip) {
    const now = Date.now();
    let attempt = loginAttempts.get(ip);
    if (!attempt || now - attempt.firstAt > FAIL_WINDOW_MS) {
      attempt = { count: 0, firstAt: now, blockedUntil: 0 };
    }
    attempt.count += 1;
    if (attempt.count >= MAX_FAILURES) {
      attempt.blockedUntil = now + BLOCK_MS;
      attempt.count = 0;
      attempt.firstAt = now;
    }
    loginAttempts.set(ip, attempt);
    pruneAttempts();
  }

  function clearLoginFailures(ip) {
    loginAttempts.delete(ip);
  }

  async function checkPassword(password) {
    if (!passwordHash) return false;
    try {
      return await verifyPassword(password, passwordHash);
    } catch (error) {
      console.error('[admin] ошибка проверки пароля:', error.message);
      return false;
    }
  }

  function changePassword(currentPassword, newPassword) {
    return enqueue(async () => {
      if (!passwordHash) throw httpError(503, 'Панель не настроена. Выполните на сервере: npm run admin:setup.');
      if (typeof currentPassword !== 'string' || typeof newPassword !== 'string') {
        throw httpError(400, 'Укажите текущий и новый пароль.');
      }
      if (newPassword.length < 10) throw httpError(400, 'Новый пароль должен быть не короче 10 символов.');
      if (newPassword.length > 200) throw httpError(400, 'Слишком длинный пароль (до 200 символов).');
      if (newPassword === currentPassword) throw httpError(400, 'Новый пароль должен отличаться от текущего.');
      const ok = await verifyPassword(currentPassword, passwordHash);
      if (!ok) throw httpError(400, 'Текущий пароль указан неверно.');
      const nextHash = await hashPassword(newPassword);
      const nextUpdatedAt = new Date().toISOString();
      const previousHash = passwordHash;
      const previousUpdatedAt = updatedAt;
      passwordHash = nextHash;
      updatedAt = nextUpdatedAt;
      try {
        await writeAdmin();
      } catch (error) {
        passwordHash = previousHash;
        updatedAt = previousUpdatedAt;
        throw httpError(500, 'Не удалось сохранить новый пароль. Попробуйте ещё раз.');
      }
      destroyAllSessions();
      return { updatedAt };
    });
  }

  const api = {
    init,
    isConfigured: () => Boolean(passwordHash),
    getUpdatedAt: () => updatedAt,
    checkPassword,
    changePassword,
    createSession,
    getSession,
    destroySession,
    destroyAllSessions,
    csrfMatches,
    loginBlockedMs,
    recordLoginFailure,
    clearLoginFailures,
    file
  };
  return api;
}

module.exports = { createAdmin, hashPassword, verifyPassword, SESSION_TTL_MS };
