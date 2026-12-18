/*
 * «Премио» — скрытая админ-панель: вход, редактирование каталога, загрузка фото
 * и смена пароля. Пароль и сессии проверяются только на сервере.
 */
(function () {
  'use strict';

  var API = {
    session: 'api/session',
    login: 'api/login',
    logout: 'api/logout',
    catalog: 'api/catalog',
    password: 'api/password',
    upload: 'api/upload'
  };

  var MAX_UPLOAD_BYTES = 4 * 1024 * 1024;
  var ID_RE = /^[a-z0-9][a-z0-9_-]{1,31}$/;
  var IMAGE_RE = /^assets\/img\/(?:uploads\/)?[A-Za-z0-9][A-Za-z0-9._-]*\.(?:jpg|jpeg|png|webp)$/;
  var ITEM_FIELDS = ['id', 'sku', 'type', 'category', 'name', 'desc', 'price', 'unit', 'image', 'imageAlt'];

  var state = {
    csrf: '',
    categories: [],
    items: [],
    saved: [],
    updatedAt: '',
    editingIndex: -1,
    saving: false,
    uploading: false,
    filter: { query: '', category: 'all', type: 'all' }
  };

  var confirmAction = null;

  /* ---------- Помощники ---------- */

  function $(selector, ctx) { return (ctx || document).querySelector(selector); }
  function $$(selector, ctx) { return Array.prototype.slice.call((ctx || document).querySelectorAll(selector)); }

  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (ch) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch];
    });
  }

  function clone(value) { return JSON.parse(JSON.stringify(value)); }

  function normalize(value) {
    return String(value || '').toLowerCase().replace(/ё/g, 'е');
  }

  function formatPrice(value) {
    var n = Math.round(Number(value) || 0);
    return new Intl.NumberFormat('ru-RU').format(n).replace(/\s/g, '\u00A0') + '\u00A0₽';
  }

  function formatDateTime(iso) {
    var d = new Date(iso);
    if (isNaN(d.getTime())) return String(iso || '');
    try {
      return d.toLocaleString('ru-RU', {
        day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit'
      });
    } catch (error) {
      return d.toLocaleString();
    }
  }

  function plural(n, forms) {
    var n10 = n % 10;
    var n100 = n % 100;
    if (n10 === 1 && n100 !== 11) return forms[0];
    if (n10 >= 2 && n10 <= 4 && (n100 < 12 || n100 > 14)) return forms[1];
    return forms[2];
  }

  function setBusy(btn, busy) {
    if (!btn) return;
    btn.disabled = !!busy;
    btn.classList.toggle('is-loading', !!busy);
    btn.setAttribute('aria-busy', busy ? 'true' : 'false');
  }

  function toast(message, type) {
    var box = $('#toasts');
    if (!box) return;
    while (box.children.length >= 3) box.removeChild(box.firstChild);
    var el = document.createElement('div');
    el.className = 'adm-toast' + (type ? ' adm-toast--' + type : '');
    el.setAttribute('role', type === 'error' ? 'alert' : 'status');
    el.textContent = message;
    box.appendChild(el);
    window.setTimeout(function () {
      el.classList.add('is-leaving');
      window.setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, 220);
    }, type === 'error' ? 6000 : 4200);
  }

  function api(url, options) {
    var opts = Object.assign({ method: 'GET', cache: 'no-store', headers: { Accept: 'application/json' } }, options || {});
    opts.headers = Object.assign({}, opts.headers);
    if (opts.body !== undefined) {
      opts.headers['Content-Type'] = 'application/json';
      opts.body = JSON.stringify(opts.body);
    }
    if (opts.method !== 'GET' && state.csrf) opts.headers['X-CSRF-Token'] = state.csrf;

    return window.fetch(url, opts).catch(function () {
      var error = new Error('Нет связи с сервером. Проверьте подключение и попробуйте ещё раз.');
      error.status = 0;
      throw error;
    }).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (data) {
        if (!res.ok || data.ok === false) {
          var error = new Error(data.error || 'Не удалось выполнить действие (код ' + res.status + ').');
          error.status = res.status;
          throw error;
        }
        return data;
      });
    });
  }

  /* ---------- Вход и выход ---------- */

  function showLogin(canLogin, message) {
    $('#boot-view').hidden = true;
    $('#app-view').hidden = true;
    $('#login-view').hidden = false;

    var form = $('#login-form');
    var input = $('#login-password');
    var submit = $('#login-submit');
    var errorBox = $('#login-error');

    form.reset();
    setBusy(submit, false);
    input.disabled = !canLogin;
    submit.disabled = !canLogin;

    if (!canLogin) {
      errorBox.textContent = 'Панель не настроена. На сервере выполните: npm run admin:setup';
      errorBox.hidden = false;
      return;
    }
    if (message) {
      errorBox.textContent = message;
      errorBox.hidden = false;
    } else {
      errorBox.hidden = true;
      errorBox.textContent = '';
    }
    window.setTimeout(function () { input.focus(); }, 40);
  }

  function showLoginError(message) {
    var errorBox = $('#login-error');
    errorBox.textContent = message || '';
    errorBox.hidden = !message;
  }

  function handleSessionLost(message) {
    state.csrf = '';
    state.items = [];
    state.saved = [];
    state.updatedAt = '';
    state.editingIndex = -1;
    $$('dialog[open]').forEach(function (dialog) { dialog.close(); });
    showLogin(true, message || 'Сессия истекла. Войдите снова.');
  }

  function handleAuthError(error) {
    if (error && error.status === 401) {
      handleSessionLost();
      return true;
    }
    return false;
  }

  function submitLogin(event) {
    event.preventDefault();
    var input = $('#login-password');
    var submit = $('#login-submit');
    var password = input.value;
    if (!password) {
      showLoginError('Введите пароль.');
      input.focus();
      return;
    }
    showLoginError('');
    setBusy(submit, true);
    api(API.login, { method: 'POST', body: { password: password } }).then(function (data) {
      state.csrf = data.csrfToken || '';
      input.value = '';
      return api(API.session);
    }).then(function (data) {
      if (data && data.authenticated) {
        enterApp(data);
      } else {
        showLogin(true, 'Не удалось открыть панель. Попробуйте войти ещё раз.');
      }
    }).catch(function (error) {
      showLoginError(error && error.message ? error.message : 'Не удалось войти.');
      input.focus();
      input.select();
    }).then(function () {
      setBusy(submit, false);
    });
  }

  function enterApp(data) {
    state.csrf = data.csrfToken || state.csrf;
    state.categories = Array.isArray(data.categories) ? data.categories : [];
    state.items = clone(data.items || []);
    state.saved = clone(state.items);
    state.updatedAt = data.updatedAt || '';
    state.editingIndex = -1;
    state.filter = { query: '', category: 'all', type: 'all' };

    $('#boot-view').hidden = true;
    $('#login-view').hidden = true;
    $('#app-view').hidden = false;
    $('#filter-query').value = '';
    $('#filter-category').value = 'all';
    $('#filter-type').value = 'all';

    fillCategorySelects();
    renderAll();
  }

  function fillCategorySelects() {
    var filterSelect = $('#filter-category');
    filterSelect.innerHTML = '<option value="all">Все категории</option>' +
      state.categories.map(function (category) {
        return '<option value="' + esc(category.id) + '">' + esc(category.code + ' · ' + category.title) + '</option>';
      }).join('');

    var formSelect = $('#item-category');
    formSelect.innerHTML = state.categories.map(function (category) {
      return '<option value="' + esc(category.id) + '">' + esc(category.code + ' · ' + category.title) + '</option>';
    }).join('');
  }

  function categoryLabel(id) {
    for (var i = 0; i < state.categories.length; i += 1) {
      if (state.categories[i].id === id) return state.categories[i].code + ' · ' + state.categories[i].title;
    }
    return id;
  }

  /* ---------- Состояние изменений ---------- */

  function isDirty() {
    return JSON.stringify(state.items) !== JSON.stringify(state.saved);
  }

  function countChanged() {
    var max = Math.max(state.items.length, state.saved.length);
    var changed = 0;
    for (var i = 0; i < max; i += 1) {
      if (JSON.stringify(state.items[i]) !== JSON.stringify(state.saved[i])) changed += 1;
    }
    return changed;
  }

  function updateDirtyUI() {
    var dirty = isDirty();
    $('#app-view').classList.toggle('has-dirty', dirty);
    $('#savebar').hidden = !dirty;
    if (dirty) {
      var changed = countChanged();
      $('#dirty-text').textContent = 'Несохранённые изменения: ' + changed + ' ' +
        plural(changed, ['позиция', 'позиции', 'позиций']);
    }
  }

  function updateStats() {
    $('#stat-total').textContent = String(state.items.length);
    $('#stat-work').textContent = String(state.items.filter(function (item) { return item.type === 'work'; }).length);
    $('#stat-part').textContent = String(state.items.filter(function (item) { return item.type === 'part'; }).length);
    $('#stat-popular').textContent = String(state.items.filter(function (item) { return item.popular; }).length);
  }

  /* ---------- Список каталога ---------- */

  function filteredRows() {
    var query = normalize(state.filter.query).trim();
    var words = query.split(/\s+/).filter(Boolean);
    return state.items.map(function (item, index) {
      return { item: item, index: index };
    }).filter(function (row) {
      var item = row.item;
      if (state.filter.category !== 'all' && item.category !== state.filter.category) return false;
      if (state.filter.type !== 'all' && item.type !== state.filter.type) return false;
      if (!words.length) return true;
      var hay = normalize([item.name, item.desc, item.sku, item.id, categoryLabel(item.category)].join(' '));
      return words.every(function (word) { return hay.indexOf(word) !== -1; });
    });
  }

  function rowHtml(item, index, total) {
    var thumb = item.image
      ? '<img src="/' + esc(item.image) + '" alt="" width="68" height="52" loading="lazy">'
      : 'нет фото';
    var price = (item.type === 'work' ? 'от ' : '') + formatPrice(item.price);

    return '<li class="adm-row" data-index="' + index + '" data-id="' + esc(item.id) + '">' +
      '<div class="adm-row__order">' +
        '<button class="adm-icon-btn" type="button" data-action="up" aria-label="Поднять позицию ' + esc(item.name) + ' выше" title="Выше"' + (index === 0 ? ' disabled' : '') + '><span aria-hidden="true">↑</span></button>' +
        '<button class="adm-icon-btn" type="button" data-action="down" aria-label="Опустить позицию ' + esc(item.name) + ' ниже" title="Ниже"' + (index === total - 1 ? ' disabled' : '') + '><span aria-hidden="true">↓</span></button>' +
      '</div>' +
      '<div class="adm-row__main">' +
        '<span class="adm-row__thumb">' + thumb + '</span>' +
        '<div class="adm-row__text">' +
          '<div class="adm-row__meta">' +
            '<span class="adm-tag">' + esc(item.sku) + '</span>' +
            '<span class="adm-id">ID: ' + esc(item.id) + '</span>' +
            '<span class="adm-badge adm-badge--' + (item.type === 'work' ? 'work' : 'part') + '">' + (item.type === 'work' ? 'Работа' : 'Товар') + '</span>' +
            (item.popular ? '<span class="adm-badge adm-badge--popular">На главной</span>' : '') +
          '</div>' +
          '<h3 class="adm-row__name">' + esc(item.name) + '</h3>' +
          '<p class="adm-row__desc">' + esc(item.desc) + '</p>' +
          '<p class="adm-row__cat">' + esc(categoryLabel(item.category)) + '</p>' +
        '</div>' +
      '</div>' +
      '<div class="adm-row__price">' +
        '<span class="adm-row__price-num">' + esc(price) + '</span>' +
        '<span class="adm-row__unit">' + esc(item.unit) + '</span>' +
      '</div>' +
      '<div class="adm-row__actions">' +
        '<button class="btn btn--quiet btn--sm" type="button" data-action="edit" aria-label="Изменить позицию ' + esc(item.name) + '">Изменить</button>' +
        '<button class="adm-icon-btn adm-icon-btn--danger" type="button" data-action="delete" aria-label="Удалить позицию ' + esc(item.name) + '" title="Удалить"><span aria-hidden="true">×</span></button>' +
      '</div>' +
    '</li>';
  }

  function renderList() {
    var list = $('#catalog-list');
    var empty = $('#empty-state');
    var count = $('#visible-count');
    var rows = filteredRows();

    list.innerHTML = rows.map(function (row) { return rowHtml(row.item, row.index, state.items.length); }).join('');

    var hasFilters = Boolean(state.filter.query.trim()) || state.filter.category !== 'all' || state.filter.type !== 'all';
    empty.hidden = rows.length > 0;

    if (!rows.length) {
      if (!state.items.length) {
        $('#empty-title').textContent = 'В каталоге пока нет позиций';
        $('#empty-text').textContent = 'Нажмите «Добавить позицию», заполните карточку и сохраните изменения — позиция сразу появится на сайте.';
        $('#reset-filters').hidden = true;
      } else {
        $('#empty-title').textContent = 'Ничего не найдено';
        $('#empty-text').textContent = 'Попробуйте изменить запрос или сбросить фильтры.';
        $('#reset-filters').hidden = !hasFilters;
      }
    }

    if (!state.items.length) {
      count.textContent = 'Каталог пуст';
    } else if (rows.length === state.items.length) {
      count.textContent = 'Показаны все ' + state.items.length + ' ' +
        plural(state.items.length, ['позиция', 'позиции', 'позиций']);
    } else {
      count.textContent = 'Показано ' + rows.length + ' из ' + state.items.length + ' ' +
        plural(state.items.length, ['позиции', 'позиций', 'позиций']);
    }
  }

  function renderAll() {
    renderList();
    updateStats();
    updateDirtyUI();
    var savedAt = $('#saved-at');
    savedAt.textContent = state.updatedAt
      ? 'Последнее сохранение: ' + formatDateTime(state.updatedAt) + ' · изменения после сохранения сразу видны на сайте'
      : '';
  }

  function moveItem(index, delta) {
    var target = index + delta;
    if (target < 0 || target >= state.items.length) return;
    var moved = state.items[index];
    state.items[index] = state.items[target];
    state.items[target] = moved;
    renderAll();
    var button = $('#catalog-list li[data-id="' + moved.id + '"] button[data-action="' + (delta < 0 ? 'up' : 'down') + '"]');
    if (button && !button.disabled) button.focus();
  }

  /* ---------- Диалог позиции ---------- */

  function itemField(name) {
    return $('#item-form').elements.namedItem(name);
  }

  function clearItemErrors() {
    $$('#item-form [data-error-for]').forEach(function (el) {
      el.textContent = '';
      el.hidden = true;
    });
    $$('#item-form [aria-invalid="true"]').forEach(function (el) { el.removeAttribute('aria-invalid'); });
    var top = $('#item-error');
    top.textContent = '';
    top.hidden = true;
  }

  function setItemError(name, message) {
    var errorEl = $('#item-form [data-error-for="' + name + '"]');
    if (errorEl) {
      errorEl.textContent = message || '';
      errorEl.hidden = !message;
    }
    var field = itemField(name);
    if (field && field.setAttribute) {
      if (message) field.setAttribute('aria-invalid', 'true');
      else field.removeAttribute('aria-invalid');
    }
  }

  function updateImagePreview() {
    var value = $('#item-image').value.trim();
    var img = $('#item-image-preview');
    var empty = $('#item-image-empty');
    if (IMAGE_RE.test(value)) {
      img.src = '/' + value;
      img.alt = $('#item-image-alt').value.trim() || 'Предпросмотр фото';
      img.hidden = false;
      empty.hidden = true;
    } else {
      img.hidden = true;
      img.removeAttribute('src');
      img.alt = '';
      empty.hidden = false;
    }
  }

  function openItemDialog(index) {
    var editing = typeof index === 'number' && index >= 0;
    state.editingIndex = editing ? index : -1;

    var defaultCategory = state.filter.category !== 'all'
      ? state.filter.category
      : (state.categories[0] ? state.categories[0].id : 'diag');
    var item = editing ? state.items[index] : {
      id: '', sku: '', type: 'work', category: defaultCategory, popular: false,
      name: '', desc: '', price: '', unit: 'за работу', image: '', imageAlt: ''
    };

    var form = $('#item-form');
    form.reset();
    clearItemErrors();

    itemField('id').value = item.id || '';
    itemField('id').readOnly = editing;
    itemField('id').classList.toggle('adm-readonly', editing);
    $('#item-id-hint').textContent = editing
      ? 'ID нельзя изменить: на него ссылаются корзины покупателей.'
      : 'Латинские буквы, цифры, дефис. Например, d16 или p09.';

    itemField('sku').value = item.sku || '';
    itemField('type').value = item.type === 'part' ? 'part' : 'work';
    itemField('category').value = item.category || defaultCategory;
    itemField('name').value = item.name || '';
    itemField('desc').value = item.desc || '';
    itemField('price').value = item.price === '' || item.price == null ? '' : String(item.price);
    itemField('unit').value = item.unit || '';
    itemField('popular').checked = !!item.popular;
    itemField('image').value = item.image || '';
    itemField('imageAlt').value = item.imageAlt || '';
    $('#item-image-file').value = '';

    updateImagePreview();

    $('#item-dialog-title').textContent = editing ? 'Редактирование позиции' : 'Новая позиция';
    $('#item-dialog-kind').textContent = editing ? 'ID: ' + item.id : 'Позиция каталога';
    $('#item-submit').textContent = editing ? 'Применить изменения' : 'Добавить позицию';

    var dialog = $('#item-dialog');
    dialog.showModal();
    window.setTimeout(function () { itemField('name').focus(); }, 30);
  }

  function validateItemForm() {
    var editing = state.editingIndex >= 0;
    var item = {
      id: String(itemField('id').value || '').trim().toLowerCase(),
      sku: String(itemField('sku').value || '').trim(),
      type: String(itemField('type').value || ''),
      category: String(itemField('category').value || ''),
      popular: !!itemField('popular').checked,
      name: String(itemField('name').value || '').trim(),
      desc: String(itemField('desc').value || '').trim(),
      priceRaw: String(itemField('price').value || '').trim(),
      unit: String(itemField('unit').value || '').trim(),
      image: String(itemField('image').value || '').trim(),
      imageAlt: String(itemField('imageAlt').value || '').trim()
    };

    var errors = {};

    if (!ID_RE.test(item.id)) {
      errors.id = 'ID: от 2 до 32 символов — латинские буквы, цифры, дефис или подчёркивание.';
    } else if (editing) {
      var current = state.items[state.editingIndex];
      if (current && current.id !== item.id) errors.id = 'ID существующей позиции менять нельзя.';
    } else if (state.items.some(function (row) { return row.id === item.id; })) {
      errors.id = 'Позиция с таким ID уже есть в каталоге.';
    }

    if (!item.sku) errors.sku = 'Укажите код в прайсе.';
    else if (item.sku.length > 40) errors.sku = 'Код — не длиннее 40 символов.';

    if (item.type !== 'work' && item.type !== 'part') errors.type = 'Выберите тип позиции.';
    if (!state.categories.some(function (category) { return category.id === item.category; })) {
      errors.category = 'Выберите категорию.';
    }

    if (item.name.length < 2) errors.name = 'Укажите название — минимум 2 символа.';
    else if (item.name.length > 140) errors.name = 'Название — не длиннее 140 символов.';

    if (item.desc.length < 2) errors.desc = 'Добавьте описание — минимум 2 символа.';
    else if (item.desc.length > 600) errors.desc = 'Описание — не длиннее 600 символов.';

    var price = Number(item.priceRaw.replace(/[\s\u00A0]/g, '').replace(',', '.'));
    if (!item.priceRaw || !isFinite(price) || Math.floor(price) !== price || price < 0 || price > 10000000) {
      errors.price = 'Целое число рублей от 0 до 10 000 000 — без пробелов и знаков.';
    }

    if (!item.unit) errors.unit = 'Укажите единицу: «за работу», «за шт.» и т. п.';
    else if (item.unit.length > 40) errors.unit = 'Единица — не длиннее 40 символов.';

    if (item.image && (item.image.length > 160 || item.image.indexOf('..') !== -1 || !IMAGE_RE.test(item.image))) {
      errors.image = 'Путь вида assets/img/имя.jpg или assets/img/uploads/имя.jpg (jpg, png, webp).';
    }
    if (item.image && item.imageAlt.length < 2) errors.imageAlt = 'Опишите фото для незрячих посетителей.';
    else if (item.imageAlt.length > 200) errors.imageAlt = 'Альтернативный текст — не длиннее 200 символов.';

    ITEM_FIELDS.forEach(function (name) { setItemError(name, errors[name] || ''); });

    var first = ITEM_FIELDS.filter(function (name) { return errors[name]; })[0];
    if (first) {
      var field = itemField(first);
      if (field && field.focus) field.focus();
      return null;
    }

    var result = {
      id: item.id,
      sku: item.sku,
      type: item.type,
      category: item.category,
      popular: item.popular,
      name: item.name,
      desc: item.desc,
      price: price,
      unit: item.unit
    };
    if (item.image) {
      result.image = item.image;
      result.imageAlt = item.imageAlt;
    }
    return result;
  }

  function submitItem(event) {
    event.preventDefault();
    var item = validateItemForm();
    if (!item) return;

    var editing = state.editingIndex >= 0;
    if (editing) state.items[state.editingIndex] = item;
    else state.items.push(item);

    $('#item-dialog').close();
    state.editingIndex = -1;
    renderAll();

    var focusTarget = $('#catalog-list li[data-id="' + item.id + '"] button[data-action="edit"]') || $('#add-btn');
    if (focusTarget) focusTarget.focus();

    toast(editing
      ? 'Позиция изменена. Не забудьте сохранить изменения.'
      : 'Позиция добавлена. Не забудьте сохранить изменения.', 'info');
  }

  function askDelete(index) {
    var item = state.items[index];
    if (!item) return;
    openConfirm({
      eyebrow: 'Удаление',
      title: 'Удалить позицию?',
      text: '«' + item.name + '» (' + item.sku + ') исчезнет с сайта после сохранения. Если она уже лежит в корзине покупателя, заказ с ней не отправится.',
      okLabel: 'Удалить',
      danger: true,
      onOk: function () {
        var position = state.items.indexOf(item);
        if (position !== -1) state.items.splice(position, 1);
        renderAll();
        var next = $('#catalog-list li button[data-action="edit"]') || $('#add-btn');
        if (next) next.focus();
        toast('Позиция удалена. Не забудьте сохранить изменения.', 'info');
      }
    });
  }

  /* ---------- Загрузка фото ---------- */

  function readFileAsDataUrl(file) {
    return new Promise(function (resolve, reject) {
      var reader = new FileReader();
      reader.onload = function () { resolve(String(reader.result || '')); };
      reader.onerror = function () { reject(new Error('Не удалось прочитать файл.')); };
      reader.readAsDataURL(file);
    });
  }

  function uploadPhoto(event) {
    var input = event.target;
    var file = input.files && input.files[0];
    if (!file || state.uploading) return;
    if (!/^image\/(jpeg|png|webp)$/.test(file.type)) {
      toast('Поддерживаются только JPG, PNG и WebP.', 'error');
      input.value = '';
      return;
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      toast('Фото больше 4 МБ — сожмите его или выберите файл поменьше.', 'error');
      input.value = '';
      return;
    }

    state.uploading = true;
    var label = $('label[for="item-image-file"]');
    label.classList.add('is-disabled');
    label.textContent = 'Загружаем…';

    readFileAsDataUrl(file).then(function (dataUrl) {
      return api(API.upload, { method: 'POST', body: { data: dataUrl } });
    }).then(function (data) {
      itemField('image').value = data.path;
      setItemError('image', '');
      updateImagePreview();
      toast('Фото загружено. Оно появится на сайте после сохранения позиции.', 'ok');
    }).catch(function (error) {
      if (error && error.status === 401) {
        $('#item-dialog').close();
        handleSessionLost();
        return;
      }
      toast(error && error.message ? error.message : 'Не удалось загрузить фото.', 'error');
    }).then(function () {
      state.uploading = false;
      label.classList.remove('is-disabled');
      label.textContent = 'Загрузить фото';
      input.value = '';
    });
  }

  /* ---------- Сохранение и конфликты ---------- */

  function submitSave() {
    if (state.saving) return;
    var button = $('#save-btn');
    state.saving = true;
    setBusy(button, true);

    api(API.catalog, {
      method: 'PUT',
      body: { items: state.items, baseUpdatedAt: state.updatedAt }
    }).then(function (data) {
      state.items = clone(data.items || []);
      state.saved = clone(state.items);
      state.updatedAt = data.updatedAt || '';
      renderAll();
      toast('Каталог сохранён — изменения уже на сайте.', 'ok');
    }).catch(function (error) {
      if (handleAuthError(error)) return;
      if (error && error.status === 409) {
        openConfirm({
          eyebrow: 'Конфликт версий',
          title: 'Каталог уже обновлён',
          text: 'В другой вкладке или на другом устройстве уже сохранены изменения. Загрузить актуальную версию с сервера? Несохранённые правки в этой вкладке будут потеряны.',
          okLabel: 'Загрузить с сервера',
          danger: false,
          onOk: reloadFromServer
        });
        return;
      }
      toast(error && error.message ? error.message : 'Не удалось сохранить каталог.', 'error');
    }).then(function () {
      state.saving = false;
      setBusy(button, false);
    });
  }

  function reloadFromServer() {
    api(API.session).then(function (data) {
      if (!data || !data.authenticated) { handleSessionLost(); return; }
      state.csrf = data.csrfToken || state.csrf;
      state.items = clone(data.items || []);
      state.saved = clone(state.items);
      state.updatedAt = data.updatedAt || '';
      renderAll();
      toast('Загружена актуальная версия каталога.', 'ok');
    }).catch(function (error) {
      if (handleAuthError(error)) return;
      toast(error && error.message ? error.message : 'Не удалось загрузить каталог.', 'error');
    });
  }

  function askDiscard() {
    if (!isDirty()) return;
    openConfirm({
      eyebrow: 'Отмена правок',
      title: 'Отменить несохранённые изменения?',
      text: 'Каталог вернётся к последней сохранённой версии. Это действие нельзя отменить.',
      okLabel: 'Отменить правки',
      danger: true,
      onOk: function () {
        state.items = clone(state.saved);
        renderAll();
        toast('Несохранённые изменения отменены.', 'info');
      }
    });
  }

  /* ---------- Подтверждение ---------- */

  function openConfirm(options) {
    confirmAction = typeof options.onOk === 'function' ? options.onOk : null;
    $('#confirm-eyebrow').textContent = options.eyebrow || 'Подтверждение';
    $('#confirm-title').textContent = options.title || '';
    $('#confirm-text').textContent = options.text || '';
    var ok = $('#confirm-ok');
    ok.textContent = options.okLabel || 'Подтвердить';
    ok.classList.toggle('btn--danger', !!options.danger);
    ok.classList.toggle('btn--primary', !options.danger);
    var dialog = $('#confirm-dialog');
    if (dialog.open) dialog.close();
    dialog.showModal();
    window.setTimeout(function () {
      (options.danger ? $('#confirm-cancel') : ok).focus();
    }, 30);
  }

  function onConfirmOk() {
    var action = confirmAction;
    confirmAction = null;
    $('#confirm-dialog').close();
    if (action) action();
  }

  /* ---------- Пароль ---------- */

  function hidePasswordErrors() {
    var top = $('#password-error');
    top.textContent = '';
    top.hidden = true;
    $$('#password-form [data-password-error]').forEach(function (el) {
      el.textContent = '';
      el.hidden = true;
    });
    $$('#password-form [aria-invalid="true"]').forEach(function (el) { el.removeAttribute('aria-invalid'); });
  }

  function setPasswordError(name, message) {
    var el = $('#password-form [data-password-error="' + name + '"]');
    if (el) {
      el.textContent = message || '';
      el.hidden = !message;
    }
    var field = $('#password-form').elements.namedItem(name);
    if (field && field.setAttribute) {
      if (message) field.setAttribute('aria-invalid', 'true');
      else field.removeAttribute('aria-invalid');
    }
  }

  function openPasswordDialog() {
    if (isDirty()) {
      toast('Сначала сохраните или отмените изменения каталога.', 'error');
      return;
    }
    $('#password-form').reset();
    hidePasswordErrors();
    $('#password-dialog').showModal();
    window.setTimeout(function () { $('#password-current').focus(); }, 30);
  }

  function submitPassword(event) {
    event.preventDefault();
    var form = $('#password-form');
    var current = String(form.elements.namedItem('current').value || '');
    var next = String(form.elements.namedItem('next').value || '');
    var repeat = String(form.elements.namedItem('repeat').value || '');

    hidePasswordErrors();
    var errors = {};
    if (!current) errors.current = 'Введите текущий пароль.';
    if (next.length < 10) errors.next = 'Новый пароль — не короче 10 символов.';
    else if (next.length > 200) errors.next = 'Слишком длинный пароль (до 200 символов).';
    else if (next === current) errors.next = 'Новый пароль должен отличаться от текущего.';
    if (!repeat) errors.repeat = 'Повторите новый пароль.';
    else if (repeat !== next) errors.repeat = 'Пароли не совпадают.';

    ['current', 'next', 'repeat'].forEach(function (name) { setPasswordError(name, errors[name] || ''); });
    var first = ['current', 'next', 'repeat'].filter(function (name) { return errors[name]; })[0];
    if (first) {
      var field = form.elements.namedItem(first);
      if (field && field.focus) field.focus();
      return;
    }

    var submit = $('#password-submit');
    setBusy(submit, true);
    api(API.password, {
      method: 'POST',
      body: { currentPassword: current, newPassword: next }
    }).then(function () {
      $('#password-dialog').close();
      state.csrf = '';
      state.items = [];
      state.saved = [];
      state.updatedAt = '';
      showLogin(true, 'Пароль изменён. Войдите с новым паролем.');
      toast('Пароль изменён. Все сеансы завершены.', 'ok');
    }).catch(function (error) {
      if (error && error.status === 401) {
        $('#password-dialog').close();
        handleSessionLost();
        return;
      }
      var top = $('#password-error');
      top.textContent = error && error.message ? error.message : 'Не удалось сменить пароль.';
      top.hidden = false;
    }).then(function () {
      setBusy(submit, false);
    });
  }

  function doLogout() {
    var button = $('#logout-btn');
    setBusy(button, true);
    api(API.logout, { method: 'POST' }).then(function () {
      state.csrf = '';
      state.items = [];
      state.saved = [];
      state.updatedAt = '';
      showLogin(true);
    }).catch(function (error) {
      if (handleAuthError(error)) return;
      toast(error && error.message ? error.message : 'Не удалось выйти.', 'error');
    }).then(function () {
      setBusy(button, false);
    });
  }

  function askLogout() {
    if (!isDirty()) { doLogout(); return; }
    openConfirm({
      eyebrow: 'Выход',
      title: 'Выйти без сохранения?',
      text: 'Несохранённые изменения каталога будут потеряны.',
      okLabel: 'Выйти без сохранения',
      danger: true,
      onOk: doLogout
    });
  }

  /* ---------- События ---------- */

  function bindEvents() {
    $('#login-form').addEventListener('submit', submitLogin);

    $$('[data-toggle-password]').forEach(function (button) {
      button.addEventListener('click', function () {
        var input = document.getElementById(button.getAttribute('data-toggle-password'));
        if (!input) return;
        var show = input.type === 'password';
        input.type = show ? 'text' : 'password';
        button.textContent = show ? 'Скрыть' : 'Показать';
        button.setAttribute('aria-pressed', show ? 'true' : 'false');
        button.setAttribute('aria-label', show ? 'Скрыть пароль' : 'Показать пароль');
      });
    });

    $$('[data-close-dialog]').forEach(function (button) {
      button.addEventListener('click', function () {
        var dialog = document.getElementById(button.getAttribute('data-close-dialog'));
        if (dialog && dialog.open) dialog.close();
      });
    });

    ['password-dialog', 'confirm-dialog'].forEach(function (id) {
      var dialog = document.getElementById(id);
      dialog.addEventListener('click', function (event) {
        if (event.target === dialog) dialog.close();
      });
    });

    $('#confirm-dialog').addEventListener('close', function () { confirmAction = null; });

    $('#item-dialog').addEventListener('close', function () {
      state.editingIndex = -1;
      clearItemErrors();
    });

    $('#filter-query').addEventListener('input', function (event) {
      state.filter.query = event.target.value;
      renderList();
    });
    $('#filter-category').addEventListener('change', function (event) {
      state.filter.category = event.target.value;
      renderList();
    });
    $('#filter-type').addEventListener('change', function (event) {
      state.filter.type = event.target.value;
      renderList();
    });
    $('#reset-filters').addEventListener('click', function () {
      state.filter = { query: '', category: 'all', type: 'all' };
      $('#filter-query').value = '';
      $('#filter-category').value = 'all';
      $('#filter-type').value = 'all';
      renderList();
      $('#filter-query').focus();
    });

    $('#add-btn').addEventListener('click', function () { openItemDialog(null); });
    $('#item-form').addEventListener('submit', submitItem);

    $('#catalog-list').addEventListener('click', function (event) {
      var button = event.target.closest ? event.target.closest('button[data-action]') : null;
      if (!button) return;
      var row = button.closest('li[data-index]');
      if (!row) return;
      var index = Number(row.getAttribute('data-index'));
      if (!isFinite(index) || !state.items[index] || button.disabled) return;
      var action = button.getAttribute('data-action');
      if (action === 'edit') openItemDialog(index);
      else if (action === 'delete') askDelete(index);
      else if (action === 'up') moveItem(index, -1);
      else if (action === 'down') moveItem(index, 1);
    });

    $('#save-btn').addEventListener('click', submitSave);
    $('#discard-btn').addEventListener('click', askDiscard);
    $('#confirm-ok').addEventListener('click', onConfirmOk);
    $('#confirm-dialog').addEventListener('cancel', function () { confirmAction = null; });

    $('#password-open').addEventListener('click', openPasswordDialog);
    $('#password-form').addEventListener('submit', submitPassword);
    $('#logout-btn').addEventListener('click', askLogout);

    $('#item-image').addEventListener('input', updateImagePreview);
    $('#item-image-alt').addEventListener('input', updateImagePreview);
    $('#item-image-clear').addEventListener('click', function () {
      itemField('image').value = '';
      $('#item-image-alt').value = '';
      $('#item-image-file').value = '';
      setItemError('image', '');
      setItemError('imageAlt', '');
      updateImagePreview();
      itemField('image').focus();
    });
    $('#item-image-file').addEventListener('change', uploadPhoto);

    $$('#item-form input, #item-form textarea, #item-form select').forEach(function (field) {
      field.addEventListener('input', function () {
        var name = field.getAttribute('name');
        if (name) setItemError(name, '');
      });
      field.addEventListener('change', function () {
        var name = field.getAttribute('name');
        if (name) setItemError(name, '');
      });
    });

    $$('#password-form input').forEach(function (field) {
      field.addEventListener('input', function () {
        var name = field.getAttribute('name');
        if (name) setPasswordError(name, '');
      });
    });

    window.addEventListener('beforeunload', function (event) {
      if (!isDirty()) return;
      event.preventDefault();
      event.returnValue = '';
    });
  }

  function init() {
    bindEvents();
    api(API.session).then(function (data) {
      if (data && data.authenticated) enterApp(data);
      else showLogin(data.configured !== false);
    }).catch(function (error) {
      showLogin(true, error && error.message ? error.message : 'Не удалось связаться с сервером.');
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
