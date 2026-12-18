/*
 * «Премио» — настройка скрытой админ-панели.
 *
 *   npm run admin:setup                     — создать пароль и путь (если ещё не заданы)
 *   npm run admin:setup -- --reset          — задать новый случайный пароль
 *   npm run admin:setup -- --reset-path     — придумать новый скрытый путь
 *   npm run admin:setup -- --password "…"   — задать свой пароль (от 10 символов)
 *
 * Пароль сохраняется только как scrypt-хеш в data/admin.json (плюс ежедневная
 * резервная копия в data/backups). Путь панели хранится в .env (ADMIN_PATH).
 * После смены пароля этим скриптом перезапустите сервер.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { hashPassword } = require('../lib/admin');
const { ensureDir, atomicWrite, backupDaily } = require('../lib/files');

const ROOT = path.resolve(__dirname, '..');
const ENV_FILE = path.join(ROOT, '.env');
const ENV_EXAMPLE = path.join(ROOT, '.env.example');
const DATA_DIR = path.resolve(ROOT, process.env.PREMIO_DATA_DIR || 'data');
const ADMIN_FILE = path.join(DATA_DIR, 'admin.json');
const BACKUP_DIR = path.join(DATA_DIR, 'backups');

const RESERVED_PATHS = new Set([
  '/admin', '/administrator', '/panel', '/login', '/dashboard', '/manager', '/cms',
  '/wp-admin', '/wp-login', '/backend', '/control', '/auth', '/account'
]);

function validAdminPath(value) {
  return /^\/[A-Za-z0-9][A-Za-z0-9_/-]{4,79}$/.test(value) &&
    !value.includes('//') && !value.includes('..') &&
    !value.startsWith('/api/') && value !== '/api' &&
    !value.startsWith('/assets/') && value !== '/assets' &&
    !RESERVED_PATHS.has(value.toLowerCase());
}

function parseArgs(argv) {
  const args = { reset: false, resetPath: false, password: null };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--reset') args.reset = true;
    else if (arg === '--reset-path') args.resetPath = true;
    else if (arg === '--password') { args.password = argv[i + 1] || ''; i += 1; }
    else if (arg.startsWith('--password=')) args.password = arg.slice('--password='.length);
  }
  return args;
}

function envValue(text, key) {
  const match = new RegExp('^\\s*' + key + '\\s*=\\s*(.*)$', 'm').exec(text);
  if (!match) return '';
  let value = match[1].trim();
  if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
    value = value.slice(1, -1);
  }
  return value;
}

function removeEnvKey(text, key) {
  return text.split(/\r?\n/).filter((line) => !new RegExp('^\\s*' + key + '\\s*=').test(line)).join('\n');
}

function upsertEnvKey(text, key, value) {
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const lines = text.split(/\r?\n/);
  let found = false;
  const out = lines.map((line) => {
    if (new RegExp('^\\s*' + key + '\\s*=').test(line)) {
      found = true;
      return key + '=' + value;
    }
    return line;
  });
  if (!found) {
    while (out.length && out[out.length - 1] === '') out.pop();
    out.push(key + '=' + value);
  }
  return out.join(eol) + eol;
}

function randomPath() {
  return '/premio-panel-' + crypto.randomBytes(6).toString('hex');
}

function randomPassword() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  const bytes = crypto.randomBytes(48);
  let out = '';
  for (let i = 0; i < bytes.length && out.length < 16; i += 1) {
    const limit = Math.floor(256 / alphabet.length) * alphabet.length;
    if (bytes[i] < limit) out += alphabet[bytes[i] % alphabet.length];
  }
  return out;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));

  if (!fs.existsSync(ENV_FILE)) {
    if (fs.existsSync(ENV_EXAMPLE)) fs.copyFileSync(ENV_EXAMPLE, ENV_FILE);
    else fs.writeFileSync(ENV_FILE, '# Настройки сервера «Премио»\n', 'utf8');
  }

  let envText = fs.readFileSync(ENV_FILE, 'utf8');
  let adminPath = envValue(envText, 'ADMIN_PATH');
  let pathChanged = false;
  if (args.resetPath || !validAdminPath(adminPath)) {
    adminPath = randomPath();
    envText = upsertEnvKey(envText, 'ADMIN_PATH', adminPath);
    pathChanged = true;
  }

  // Открытый пароль в .env больше не нужен: храним только scrypt-хеш
  const before = envText;
  envText = removeEnvKey(envText, 'ADMIN_PASSWORD');
  envText = removeEnvKey(envText, 'ADMIN_PASSWORD_HASH');
  if (before !== envText) fs.writeFileSync(ENV_FILE, envText, 'utf8');
  else if (pathChanged) fs.writeFileSync(ENV_FILE, envText, 'utf8');

  let password = args.password;
  let generated = false;
  if (password != null) {
    if (password.length < 10) {
      console.error('Пароль должен быть не короче 10 символов.');
      process.exit(1);
    }
    if (password.length > 200) {
      console.error('Пароль слишком длинный (до 200 символов).');
      process.exit(1);
    }
  } else {
    password = randomPassword();
    generated = true;
  }

  const passwordHash = await hashPassword(password);
  await ensureDir(DATA_DIR);
  if (fs.existsSync(ADMIN_FILE)) {
    await backupDaily(ADMIN_FILE, BACKUP_DIR, 'admin', 10);
  }
  await atomicWrite(ADMIN_FILE, JSON.stringify({
    version: 1,
    passwordHash,
    updatedAt: new Date().toISOString()
  }, null, 2) + '\n');

  const port = envValue(envText, 'PORT') || process.env.PORT || '3000';
  console.log('');
  console.log('Админ-панель «Премио» настроена.');
  console.log('  Путь:      ' + adminPath + '/');
  console.log('  Локально:  http://localhost:' + port + adminPath + '/');
  console.log('  Пароль:    ' + (generated ? password + '   (показан один раз — сохраните его)' : 'задан вами; в data/admin.json хранится только scrypt-хеш'));
  if (args.reset) console.log('  Пароль заменён; все прежние сессии завершатся после перезапуска сервера.');
  console.log('');
  console.log('Перезапустите сервер (npm start), чтобы изменения вступили в силу.');
  console.log('Ссылки на панель на сайте нет — адрес и пароль никому не передавайте.');
  console.log('');
}

main().catch((error) => {
  console.error('Ошибка настройки:', error.message);
  process.exit(1);
});
