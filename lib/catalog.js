/*
 * «Премио» — хранилище каталога (data/catalog.json).
 * Источник правды для публичного сайта, расчёта заказов и админ-панели.
 * При первом запуске создаётся из встроенного семени assets/js/data.js.
 */
'use strict';

const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const { ensureDir, atomicWrite, backupDaily, fileStamp, createQueue } = require('./files');

const MAX_ITEMS = 300;
const MAX_PRICE = 10000000;
const ID_RE = /^[a-z0-9][a-z0-9_-]{1,31}$/;
const IMAGE_RE = /^assets\/img\/(?:uploads\/)?[A-Za-z0-9][A-Za-z0-9._-]*\.(?:jpg|jpeg|png|webp)$/;

function httpError(status, message) {
  const error = new Error(message);
  error.status = status;
  return error;
}

function plain(value) {
  return String(value == null ? '' : value)
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .trim();
}

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

/*
 * Проверяет и нормализует массив позиций каталога.
 * Возвращает { errors: string[], items: object[] }.
 */
function validateItems(rawItems, options) {
  const errors = [];
  const categoryIds = options.categoryIds;
  const root = options.root;

  if (!Array.isArray(rawItems)) {
    return { errors: ['Каталог должен быть списком позиций.'], items: [] };
  }
  if (!rawItems.length) errors.push('В каталоге должна остаться хотя бы одна позиция.');
  if (rawItems.length > MAX_ITEMS) errors.push('Слишком много позиций: максимум ' + MAX_ITEMS + '.');

  const items = [];
  const seenIds = new Set();

  rawItems.slice(0, MAX_ITEMS).forEach((raw, index) => {
    const label = 'Позиция № ' + (index + 1);
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      errors.push(label + ': некорректные данные.');
      return;
    }

    const item = {};
    const name = plain(raw.name);
    const display = name ? '«' + name.slice(0, 40) + '»' : label;
    const before = errors.length;

    item.id = plain(raw.id).toLowerCase();
    if (!ID_RE.test(item.id)) {
      errors.push(display + ': ID должен состоять из латинских букв, цифр, дефиса или подчёркивания (2–32 символа).');
    } else if (seenIds.has(item.id)) {
      errors.push(display + ': ID «' + item.id + '» уже используется.');
    } else {
      seenIds.add(item.id);
    }

    item.sku = plain(raw.sku).slice(0, 40);
    if (!item.sku) errors.push(display + ': укажите код (например, Д-01).');

    item.type = plain(raw.type);
    if (item.type !== 'work' && item.type !== 'part') {
      errors.push(display + ': тип должен быть «work» (работа) или «part» (товар).');
    }

    item.category = plain(raw.category);
    if (!categoryIds.has(item.category)) {
      errors.push(display + ': выберите категорию из списка.');
    }

    item.popular = raw.popular === true;

    if (name.length < 2 || name.length > 140) {
      errors.push(display + ': название должно быть от 2 до 140 символов.');
    }
    item.name = name;

    const desc = plain(raw.desc);
    if (desc.length < 2 || desc.length > 600) {
      errors.push(display + ': описание должно быть от 2 до 600 символов.');
    }
    item.desc = desc;

    let price = NaN;
    if (typeof raw.price === 'number') {
      price = raw.price;
    } else if (typeof raw.price === 'string' && raw.price.trim() !== '') {
      price = Number(raw.price.replace(/[\s\u00A0]/g, '').replace(',', '.'));
    }
    if (!Number.isFinite(price) || !Number.isInteger(price) || price < 0 || price > MAX_PRICE) {
      errors.push(display + ': цена должна быть целым числом от 0 до ' + MAX_PRICE + ' ₽.');
    } else {
      item.price = price;
    }

    item.unit = plain(raw.unit).slice(0, 40);
    if (!item.unit) errors.push(display + ': укажите единицу («за работу», «за шт.» и т. п.).');

    const image = plain(raw.image);
    if (image) {
      if (image.length > 160 || image.includes('..') || !IMAGE_RE.test(image)) {
        errors.push(display + ': путь к фото должен быть вида assets/img/имя.jpg или assets/img/uploads/имя.jpg (jpg, png или webp).');
      } else if (root && !fs.existsSync(path.join(root, image))) {
        errors.push(display + ': файл фото «' + image + '» не найден в папке assets/img.');
      } else {
        item.image = image;
      }
    }

    const imageAlt = plain(raw.imageAlt);
    if (image && imageAlt.length < 2) {
      errors.push(display + ': опишите фото в поле «Альтернативный текст».');
    } else if (imageAlt.length > 200) {
      errors.push(display + ': альтернативный текст фото — не длиннее 200 символов.');
    } else if (imageAlt) {
      item.imageAlt = imageAlt;
    }

    if (errors.length === before && item.price === undefined) item.price = 0;
    items.push(item);
  });

  return { errors, items };
}

function createCatalogStore(options) {
  const root = options.root;
  const dataDir = options.dataDir;
  const seed = options.seed;
  const file = path.join(dataDir, 'catalog.json');
  const backupDir = path.join(dataDir, 'backups');
  const categoryIds = new Set(seed.categories.map((category) => category.id));

  let items = [];
  let updatedAt = '';
  let map = new Map();
  const enqueue = createQueue();

  function apply(nextItems, nextUpdatedAt) {
    items = nextItems;
    updatedAt = nextUpdatedAt;
    map = new Map(items.map((item) => [item.id, item]));
  }

  function validate(rawItems) {
    return validateItems(rawItems, { categoryIds, root });
  }

  async function init() {
    await ensureDir(dataDir);
    let loaded = false;

    if (fs.existsSync(file)) {
      try {
        const parsed = JSON.parse(await fsp.readFile(file, 'utf8'));
        const result = validate(parsed && parsed.items);
        if (result.errors.length) throw new Error(result.errors.slice(0, 3).join(' '));
        apply(result.items, plain(parsed.updatedAt) || new Date().toISOString());
        loaded = true;
      } catch (error) {
        console.error('[catalog] data/catalog.json повреждён:', error.message);
        try {
          await ensureDir(backupDir);
          await fsp.copyFile(file, path.join(backupDir, 'catalog-corrupt-' + fileStamp() + '.json'));
        } catch (copyError) { /* не критично */ }
      }
    }

    if (!loaded) {
      const result = validate(seed.catalog);
      if (result.errors.length) throw new Error('Некорректный встроенный каталог: ' + result.errors[0]);
      const stamp = new Date().toISOString();
      apply(result.items, stamp);
      try {
        await atomicWrite(file, JSON.stringify({ version: 1, updatedAt: stamp, items }, null, 2) + '\n');
      } catch (error) {
        console.error('[catalog] не удалось создать data/catalog.json:', error.message);
      }
    }

    return store;
  }

  function save(rawItems, baseUpdatedAt) {
    return enqueue(async () => {
      if (typeof baseUpdatedAt !== 'string' || baseUpdatedAt !== updatedAt) {
        throw httpError(409, 'Каталог уже изменён в другой вкладке или другим администратором. Обновите страницу и повторите правку.');
      }
      const result = validate(rawItems);
      if (result.errors.length) {
        const extra = result.errors.length > 1 ? ' (и ещё ошибок: ' + (result.errors.length - 1) + ')' : '';
        throw httpError(400, result.errors[0] + extra);
      }
      const nextUpdatedAt = new Date().toISOString();
      const payload = { version: 1, updatedAt: nextUpdatedAt, items: result.items };
      await backupDaily(file, backupDir, 'catalog', 14);
      await atomicWrite(file, JSON.stringify(payload, null, 2) + '\n');
      apply(result.items, nextUpdatedAt);
      return { items: clone(items), updatedAt };
    });
  }

  const store = {
    init,
    save,
    validate,
    getItems: () => clone(items),
    getMap: () => map,
    getUpdatedAt: () => updatedAt,
    file
  };
  return store;
}

module.exports = { createCatalogStore, validateItems, MAX_ITEMS };
