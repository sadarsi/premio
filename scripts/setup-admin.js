/*
 * «Премио» — настройка скрытой админ-панели.
 *
 *   npm run admin:setup                      — первичная настройка; если уже настроено,
 *                                              только показывает постоянный путь и ничего не меняет
 *   npm run admin:setup -- --password "…"    — задать свой пароль (от 10 символов), путь прежний
 *   npm run admin:setup -- --reset           — сгенерировать новый случайный пароль, путь прежний
 *   npm run admin:setup -- --path /мой-путь  — навсегда закрепить другой путь панели
 *   npm run admin:setup -- --reset-path      — сгенерировать новый случайный путь
 *
 * Путь панели хранится в .env (ADMIN_PATH) и НЕ меняется сам: ни при перезапуске
 * сервера, ни при повторном запуске этого скрипта. Пароль хранится только как
 * scrypt-хеш в data/admin.json (плюс ежедневная резервная копия в data/backups).
 * После смены пароля или пути этим скриптом перезапустите сервер.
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

function normalizeAdminPath(raw) {
  let value = String(raw || '').trim();
  if (!value) return '';
  if (!value.startsWith('/')) value = '/' + value;
  value = value.replace(/\/+$/, '');
  if (!/^\/[A-Za-z0-9][A-Za-z0-9_/-]{4,79}$/.test(value)) return '';
  if (value.includes('//') || value.includes('..')) return '';
  if (value === '/api' || value.startsWith('/api/')) return '';
  if (value === '/assets' || value.startsWith('/assets/')) return '';
  if (RESERVED_PATHS.has(value.toLowerCase())) return '';
  return value;
}

function parseArgs(argv) {
  const args = { reset: false, resetPath: false, password: null, path: null, help: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--reset') args.reset = true;
    else if (arg === '--reset-path') args.resetPath = true;
    else if (arg === '--password') { args.password = argv[i + 1] == null ? '' : argv[i + 1]; i += 1; }
    else if (arg.startsWith('--password=')) args.password = arg.slice('--password='.length);
    else if (arg === '--path') { args.path = argv[i + 1] == null ? '' : argv[i + 1]; i += 1; }
    else if (arg.startsWith('--path=')) args.path = arg.slice('--path='.length);
    else if (arg === '--help' || arg === '-h') args.help = true;
  }
  return args;
}

function keyPattern(key) {
  return new RegExp('^\\s*' + key + '\\s*=');
}

function envValue(text, key) {
  const re = new RegExp('^\\s*' + key + '\\s*=\\s*(.*)$', 'gm');
  let last = null;
  let match;
  while ((match = re.exec(text)) !== null) last = match[1];
  if (last == null) return '';
  let value = last.trim();
  if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
    value = value.slice(1, -1);
  }
  return value;
}

function countEnvKey(text, key) {
  const pattern = keyPattern(key);
  return text.split(/\r?\n/).filter((line) => pattern.test(line)).length;
}

function removeEnvKey(text, key) {
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const pattern = keyPattern(key);
  return text.split(/\r?\n/).filter((line) => !pattern.test(line)).join(eol);
}

/* Оставляет ключ в единственном экземпляре (на месте первого вхождения). */
function upsertEnvKey(text, key, value) {
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const pattern = keyPattern(key);
  const lines = text.split(/\r?\n/);
  let found = false;
  const out = [];
  lines.forEach((line) => {
    if (pattern.test(line)) {
      if (!found) {
        found = true;
        out.push(key + '=' + value);
      }
      return;
    }
    out.push(line);
  });
  if (!found) {
    while (out.length && out[out.length - 1] === '') out.pop();
    out.push(key + '=' + value);
  }
  while (out.length && out[out.length - 1] === '') out.pop();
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

function hasPassword(file) {
  try {
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    return typeof data.passwordHash === 'string' &&
      /^scrypt\$\d+\$\d+\$\d+\$[A-Za-z0-9_-]+\$[A-Za-z0-9_-]+$/.test(data.passwordHash);
  } catch (error) {
    return false;
  }
}

function printHelp() {
  console.log('');
  console.log('Настройка админ-панели «Премио»');
  console.log('  npm run admin:setup                      первичная настройка (повторный запуск ничего не меняет)');
  console.log('  npm run admin:setup -- --password "…"    задать свой пароль (от 10 символов)');
  console.log('  npm run admin:setup -- --reset           новый случайный пароль');
  console.log('  npm run admin:setup -- --path /мой-путь  закрепить другой постоянный путь панели');
  console.log('  npm run admin:setup -- --reset-path      новый случайный путь');
  console.log('');
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    printHelp();
    return;
  }

  if (!fs.existsSync(ENV_FILE)) {
    if (fs.existsSync(ENV_EXAMPLE)) fs.copyFileSync(ENV_EXAMPLE, ENV_FILE);
    else fs.writeFileSync(ENV_FILE, '# Настройки сервера «Премио»\n', 'utf8');
  }

  const originalEnv = fs.readFileSync(ENV_FILE, 'utf8');
  let envText = originalEnv;

  // ----- Постоянный путь панели -----
  const existingRaw = envValue(envText, 'ADMIN_PATH');
  const existingPath = normalizeAdminPath(existingRaw);
  let adminPath;
  let pathGenerated = false;
  let pathSetByUser = false;

  if (args.path != null) {
    const requested = normalizeAdminPath(args.path);
    if (!requested) {
      console.error('Некорректный путь панели: нужно от 5 до 79 символов — латиница, цифры, «-», «_» или «/»,');
      console.error('например: /premio-panel-2026. Нельзя использовать /api, /assets и типовые адреса вроде /admin.');
      process.exit(1);
    }
    adminPath = requested;
    pathSetByUser = true;
  } else if (args.resetPath) {
    adminPath = randomPath();
    pathGenerated = true;
  } else if (existingPath) {
    adminPath = existingPath; // путь уже задан — никогда не меняем его сами
  } else {
    adminPath = randomPath();
    pathGenerated = true;
  }

  const duplicates = countEnvKey(envText, 'ADMIN_PATH') > 1;
  if (adminPath !== existingRaw.replace(/\/+$/, '') || duplicates || countEnvKey(envText, 'ADMIN_PATH') === 0) {
    envText = upsertEnvKey(envText, 'ADMIN_PATH', adminPath);
  }

  // Открытый пароль в .env больше не нужен: храним только scrypt-хеш в data/admin.json
  envText = removeEnvKey(envText, 'ADMIN_PASSWORD');
  envText = removeEnvKey(envText, 'ADMIN_PASSWORD_HASH');
  const envChanged = envText !== originalEnv;
  if (envChanged) fs.writeFileSync(ENV_FILE, envText, 'utf8');

  const port = envValue(envText, 'PORT') || process.env.PORT || '3000';
  const hadPassword = hasPassword(ADMIN_FILE);
  const changingPassword = args.password != null || args.reset;

  // ----- Пароль -----
  let plainPassword = null;
  let passwordMode = 'kept'; // kept | generated | manual
  if (changingPassword) {
    if (args.password != null) {
      if (args.password.length < 10) {
        console.error('Пароль должен быть не короче 10 символов.');
        process.exit(1);
      }
      if (args.password.length > 200) {
        console.error('Пароль слишком длинный (до 200 символов).');
        process.exit(1);
      }
      plainPassword = args.password;
      passwordMode = 'manual';
    } else {
      plainPassword = randomPassword();
      passwordMode = 'generated';
    }
  } else if (!hadPassword) {
    plainPassword = randomPassword();
    passwordMode = 'generated';
  }

  if (plainPassword != null) {
    const passwordHash = await hashPassword(plainPassword);
    await ensureDir(DATA_DIR);
    if (fs.existsSync(ADMIN_FILE)) {
      await backupDaily(ADMIN_FILE, BACKUP_DIR, 'admin', 10);
    }
    await atomicWrite(ADMIN_FILE, JSON.stringify({
      version: 1,
      passwordHash,
      updatedAt: new Date().toISOString()
    }, null, 2) + '\n');
  }

  // ----- Итог -----
  const host = (envValue(envText, 'HOST') || process.env.HOST || '').trim();
  const localHost = host && host !== '0.0.0.0' && host !== '::' ? host : 'localhost';
  console.log('');
  console.log('Админ-панель «Премио»');
  console.log('  Путь:      ' + adminPath + '/');
  console.log('  Локально:  http://' + localHost + ':' + port + adminPath + '/');
  console.log('  Путь закреплён в .env (ADMIN_PATH) и не меняется при перезапуске сервера.');
  if (duplicates) console.log('  В .env были лишние строки ADMIN_PATH — оставлена одна, действует указанный выше путь.');

  if (passwordMode === 'kept') {
    console.log('  Пароль:    уже установлен, не изменён.');
    console.log('  Сменить пароль:  npm run admin:setup -- --password "новый пароль"');
    console.log('  Сбросить пароль: npm run admin:setup -- --reset');
  } else if (passwordMode === 'generated') {
    console.log('  Пароль:    ' + plainPassword + '   (показан один раз — сохраните его)');
  } else {
    console.log('  Пароль:    обновлён (задан вами); в data/admin.json хранится только scrypt-хеш.');
  }

  if (pathGenerated && !args.resetPath && !existingPath) {
    console.log('  Это первичная настройка: путь сохранён и больше сам не изменится.');
  }
  if (adminPath.replace(/^\/+/, '').length < 8) {
    console.log('  Совет: короткий путь легче угадать. Закрепить другой постоянный путь:');
    console.log('         npm run admin:setup -- --path /premio-panel-2026');
  }

  const needRestart = passwordMode !== 'kept' || envChanged;
  console.log('');
  if (needRestart) {
    console.log('Перезапустите сервер (npm start), чтобы изменения вступили в силу.');
    if (passwordMode !== 'kept') console.log('После смены пароля все прежние сеансы в панели завершатся.');
  } else {
    console.log('Всё уже настроено — перезапуск сервера не требуется.');
  }
  console.log('Ссылки на панель на сайте нет — адрес и пароль никому не передавайте.');
  console.log('');
}

main().catch((error) => {
  console.error('Ошибка настройки:', error.message);
  process.exit(1);
});
