/*
 * «Премио» — хранилище заказов и заявок в одном файле data/orders.json.
 * Больше никаких файлов на каждый заказ. Записи старше 30 дней удаляются
 * автоматически (проверка при запуске и раз в сутки).
 */
'use strict';

const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const { ensureDir, atomicWrite, backupDaily, fileStamp, createQueue } = require('./files');

const DAY_MS = 24 * 60 * 60 * 1000;

function normalizeRecord(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  if (typeof raw.id !== 'string' || !raw.id) return null;
  if (!Number.isFinite(Date.parse(raw.createdAt))) return null;
  if (raw.kind !== 'order' && raw.kind !== 'booking') return null;
  return raw;
}

function createOrdersStore(options) {
  const dataDir = options.dataDir;
  const legacyDir = options.legacyDir;
  const retentionDays = options.retentionDays || 30;
  const file = path.join(dataDir, 'orders.json');
  const backupDir = path.join(dataDir, 'backups');

  let records = [];
  let updatedAt = '';
  const enqueue = createQueue();

  function sortRecords() {
    records.sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));
  }

  async function persist() {
    const nextUpdatedAt = new Date().toISOString();
    const payload = { version: 1, updatedAt: nextUpdatedAt, records };
    await backupDaily(file, backupDir, 'orders', 14);
    await atomicWrite(file, JSON.stringify(payload, null, 2) + '\n');
    updatedAt = nextUpdatedAt;
  }

  function cleanupInternal() {
    const cutoff = Date.now() - retentionDays * DAY_MS;
    const kept = records.filter((record) => {
      const time = Date.parse(record.createdAt);
      return !Number.isFinite(time) || time >= cutoff;
    });
    const removed = records.length - kept.length;
    if (!removed) return Promise.resolve(0);
    const previous = records;
    records = kept;
    return persist().then(() => removed, (error) => {
      records = previous;
      throw error;
    });
  }

  /* Переносит старые файлы из orders/ в общий data/orders.json. */
  async function migrateLegacy() {
    if (!legacyDir || !fs.existsSync(legacyDir)) return { migrated: 0, skipped: 0 };
    let names;
    try { names = await fsp.readdir(legacyDir); } catch (error) { return { migrated: 0, skipped: 0 }; }

    const jsonFiles = names.filter((name) => name.toLowerCase().endsWith('.json'));
    if (!jsonFiles.length) return { migrated: 0, skipped: 0 };

    const knownIds = new Set(records.map((record) => record.id));
    const parsedFiles = [];
    let skipped = 0;

    for (const name of jsonFiles) {
      const full = path.join(legacyDir, name);
      try {
        const raw = JSON.parse(await fsp.readFile(full, 'utf8'));
        const record = normalizeRecord(raw);
        if (!record) { skipped += 1; console.warn('[orders] пропущен файл без обязательных полей: ' + name); continue; }
        parsedFiles.push({ name, record });
      } catch (error) {
        skipped += 1;
        console.warn('[orders] пропущен повреждённый файл ' + name + ': ' + error.message);
      }
    }

    if (!parsedFiles.length) return { migrated: 0, skipped };

    // Резервная копия исходных файлов (JSON + TXT) до удаления
    const legacyBackup = path.join(backupDir, 'orders-legacy-' + fileStamp());
    let backupOk = false;
    try {
      await ensureDir(legacyBackup);
      for (const entry of parsedFiles) {
        await fsp.copyFile(path.join(legacyDir, entry.name), path.join(legacyBackup, entry.name));
        const txt = entry.name.replace(/\.json$/i, '.txt');
        if (names.includes(txt)) {
          await fsp.copyFile(path.join(legacyDir, txt), path.join(legacyBackup, txt));
        }
      }
      backupOk = true;
    } catch (error) {
      console.error('[orders] не удалось сохранить копию старых файлов, перенос отложен:', error.message);
    }

    let added = 0;
    for (const entry of parsedFiles) {
      if (knownIds.has(entry.record.id)) continue;
      knownIds.add(entry.record.id);
      records.push(entry.record);
      added += 1;
    }
    sortRecords();

    let saved = true;
    try {
      await persist();
    } catch (error) {
      saved = false;
      console.error('[orders] не удалось записать data/orders.json:', error.message);
    }

    if (saved && backupOk) {
      for (const entry of parsedFiles) {
        try {
          await fsp.unlink(path.join(legacyDir, entry.name));
          const txt = entry.name.replace(/\.json$/i, '.txt');
          if (names.includes(txt)) await fsp.unlink(path.join(legacyDir, txt)).catch(() => {});
        } catch (error) {
          console.warn('[orders] не удалось удалить старый файл ' + entry.name + ': ' + error.message);
        }
      }
      try {
        const left = await fsp.readdir(legacyDir);
        if (!left.length) await fsp.rmdir(legacyDir);
      } catch (error) { /* папка не пуста или уже удалена */ }
    }

    return { migrated: added, skipped };
  }

  async function init() {
    await ensureDir(dataDir);
    let loaded = false;

    if (fs.existsSync(file)) {
      try {
        const parsed = JSON.parse(await fsp.readFile(file, 'utf8'));
        if (!parsed || !Array.isArray(parsed.records)) throw new Error('нет массива records');
        records = parsed.records.map(normalizeRecord).filter(Boolean);
        updatedAt = typeof parsed.updatedAt === 'string' ? parsed.updatedAt : '';
        loaded = true;
      } catch (error) {
        console.error('[orders] data/orders.json повреждён:', error.message);
        try {
          await ensureDir(backupDir);
          await fsp.copyFile(file, path.join(backupDir, 'orders-corrupt-' + fileStamp() + '.json'));
        } catch (copyError) { /* не критично */ }
        records = [];
      }
    }
    if (!loaded && !fs.existsSync(file)) {
      try {
        await persist();
      } catch (error) {
        console.error('[orders] не удалось создать data/orders.json:', error.message);
      }
    }

    const migration = await migrateLegacy();
    const removed = await cleanupInternal().catch((error) => {
      console.error('[orders] ошибка очистки старых записей:', error.message);
      return 0;
    });

    return { records: records.length, migrated: migration.migrated, skipped: migration.skipped, removed };
  }

  function add(record) {
    return enqueue(async () => {
      records.push(record);
      sortRecords();
      try {
        await persist();
      } catch (error) {
        const index = records.indexOf(record);
        if (index !== -1) records.splice(index, 1);
        throw error;
      }
      return record;
    });
  }

  function update(id, patch) {
    return enqueue(async () => {
      const index = records.findIndex((record) => record.id === id);
      if (index === -1) return false;
      const previous = Object.assign({}, records[index]);
      records[index] = Object.assign({}, records[index], patch);
      try {
        await persist();
      } catch (error) {
        records[index] = previous;
        throw error;
      }
      return true;
    });
  }

  function cleanup() {
    return enqueue(cleanupInternal);
  }

  return {
    init,
    add,
    update,
    cleanup,
    file,
    retentionDays,
    count: () => records.length,
    getUpdatedAt: () => updatedAt
  };
}

module.exports = { createOrdersStore, DAY_MS };
