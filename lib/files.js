/*
 * «Премио» — общие файловые помощники для хранилищ данных.
 * Атомарная запись (временный файл + переименование) и ежедневные резервные копии.
 */
'use strict';

const fs = require('fs');
const fsp = fs.promises;
const path = require('path');

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function ensureDir(dir) {
  await fsp.mkdir(dir, { recursive: true });
}

async function atomicWrite(file, text) {
  await ensureDir(path.dirname(file));
  const tmp = file + '.' + process.pid + '.' + Date.now() + '.tmp';
  await fsp.writeFile(tmp, text, 'utf8');
  let lastError = null;
  for (let attempt = 0; attempt < 5; attempt += 1) {
    try {
      await fsp.rename(tmp, file);
      return;
    } catch (error) {
      lastError = error;
      // На Windows антивирус или индексатор могут на мгновение занять файл
      await sleep(40 * (attempt + 1));
    }
  }
  try { await fsp.unlink(tmp); } catch (error) { /* уже удалён */ }
  throw lastError;
}

function dateStamp(date) {
  return (date || new Date()).toISOString().slice(0, 10);
}

function fileStamp() {
  return new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
}

/*
 * Одна резервная копия файла в сутки: <backupsDir>/<prefix>-YYYY-MM-DD.json.
 * Храним последние `keep` копий. Ошибки резервного копирования не должны
 * ломать основную операцию — возвращаем false и пишем предупреждение.
 */
async function backupDaily(file, backupsDir, prefix, keep) {
  try {
    if (!fs.existsSync(file)) return false;
    const target = path.join(backupsDir, prefix + '-' + dateStamp() + '.json');
    if (fs.existsSync(target)) return true;
    await ensureDir(backupsDir);
    await fsp.copyFile(file, target);
    const prefixWithDash = prefix + '-';
    const names = (await fsp.readdir(backupsDir))
      .filter((name) => name.startsWith(prefixWithDash) && /^\d{4}-\d{2}-\d{2}\.json$/.test(name.slice(prefixWithDash.length)))
      .sort();
    const limit = keep || 14;
    while (names.length > limit) {
      const old = names.shift();
      await fsp.unlink(path.join(backupsDir, old)).catch(() => {});
    }
    return true;
  } catch (error) {
    console.error('[backup] не удалось сохранить копию ' + prefix + ':', error.message);
    return false;
  }
}

/* Сериализует асинхронные операции записи: каждая следующая ждёт предыдущую. */
function createQueue() {
  let tail = Promise.resolve();
  return function enqueue(task) {
    const run = tail.then(task, task);
    tail = run.then(() => {}, () => {});
    return run;
  };
}

module.exports = { ensureDir, atomicWrite, backupDaily, dateStamp, fileStamp, createQueue };
