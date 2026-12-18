/*
 * «Премио» — общая логика сайта: иконки, меню, корзина, рендер главной,
 * отзывы, уведомления, отправка заказов и заявок.
 */
(function () {
  'use strict';

  var DATA = window.PREMIO_DATA;
  var CONFIG = window.PREMIO_CONFIG || {};
  var ICONS = window.PREMIO_ICONS;
  var CART_KEY = 'premio_cart_v1';
  var MAX_QTY = CONFIG.maxQty || 20;

  var byId = {};
  DATA.catalog.forEach(function (item) { byId[item.id] = item; });

  /* ---------- Мелкие помощники ---------- */

  function $(sel, ctx) { return (ctx || document).querySelector(sel); }
  function $$(sel, ctx) { return Array.prototype.slice.call((ctx || document).querySelectorAll(sel)); }

  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (ch) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch];
    });
  }

  function formatPrice(value) {
    var n = Math.round(Number(value) || 0);
    return new Intl.NumberFormat('ru-RU').format(n).replace(/\s/g, '\u00A0') + '\u00A0₽';
  }

  function priceHtml(item, withUnit) {
    var html = '<span class="price">' + (item.type === 'work' ? '<small>от</small>' : '') + formatPrice(item.price) + '</span>';
    if (withUnit && item.unit) html += '<span class="unit">' + esc(item.unit) + '</span>';
    return html;
  }

  function plural(n, one, few, many) {
    var n10 = n % 10;
    var n100 = n % 100;
    if (n10 === 1 && n100 !== 11) return one;
    if (n10 >= 2 && n10 <= 4 && (n100 < 12 || n100 > 14)) return few;
    return many;
  }

  function iconHtml(name, cls) {
    return '<span class="ico' + (cls ? ' ' + cls : '') + '" data-icon="' + name + '"></span>';
  }

  function mountIcons(scope) {
    if (ICONS) ICONS.mount(scope || document);
  }

  /* ---------- Уведомления ---------- */

  function toast(message, type) {
    var box = $('[data-toasts]');
    if (!box) {
      box = document.createElement('div');
      box.className = 'toasts';
      box.setAttribute('data-toasts', '');
      box.setAttribute('aria-live', 'polite');
      document.body.appendChild(box);
    }
    var node = document.createElement('div');
    node.className = 'toast' + (type === 'error' ? ' toast--error' : '');
    node.setAttribute('role', 'status');
    var ico = document.createElement('span');
    ico.className = 'ico';
    ico.innerHTML = ICONS ? ICONS.get(type === 'error' ? 'info' : 'check') : '';
    var text = document.createElement('span');
    text.textContent = message;
    node.appendChild(ico);
    node.appendChild(text);
    box.appendChild(node);
    window.setTimeout(function () {
      node.classList.add('is-leaving');
      window.setTimeout(function () { if (node.parentNode) node.parentNode.removeChild(node); }, 240);
    }, 3600);
  }

  /* ---------- Корзина ---------- */

  function readCart() {
    var raw;
    try { raw = JSON.parse(window.localStorage.getItem(CART_KEY) || '[]'); } catch (e) { raw = []; }
    if (!Array.isArray(raw)) return [];
    var out = [];
    raw.forEach(function (row) {
      if (!row || !byId[row.id]) return;
      var qty = parseInt(row.qty, 10);
      if (!(qty > 0)) return;
      qty = Math.min(qty, MAX_QTY);
      var existing = null;
      for (var i = 0; i < out.length; i++) { if (out[i].id === row.id) existing = out[i]; }
      if (existing) existing.qty = Math.min(MAX_QTY, existing.qty + qty);
      else out.push({ id: row.id, qty: qty });
    });
    return out;
  }

  function writeCart(cart) {
    try { window.localStorage.setItem(CART_KEY, JSON.stringify(cart)); } catch (e) { /* приватный режим */ }
    updateCartBadge();
    document.dispatchEvent(new CustomEvent('premio:cart'));
  }

  function cartDetails(cart) {
    var rows = (cart || readCart()).map(function (row) {
      var item = byId[row.id];
      return { item: item, qty: row.qty, sum: item.price * row.qty };
    }).filter(function (row) { return !!row.item; });
    var count = 0, total = 0, works = 0, parts = 0;
    rows.forEach(function (row) {
      count += row.qty;
      total += row.sum;
      if (row.item.type === 'work') works += row.qty; else parts += row.qty;
    });
    return { rows: rows, count: count, total: total, works: works, parts: parts };
  }

  function addToCart(id, qty) {
    if (!byId[id]) return;
    var cart = readCart();
    var step = Math.max(1, parseInt(qty, 10) || 1);
    var found = null;
    for (var i = 0; i < cart.length; i++) { if (cart[i].id === id) found = cart[i]; }
    if (found) {
      if (found.qty >= MAX_QTY) {
        toast('Больше ' + MAX_QTY + ' шт. одной позиции — уточните объём по телефону.', 'error');
        return;
      }
      found.qty = Math.min(MAX_QTY, found.qty + step);
    } else {
      cart.push({ id: id, qty: Math.min(MAX_QTY, step) });
    }
    writeCart(cart);
    toast('В корзине: ' + byId[id].name);
  }

  function setQty(id, qty) {
    var cart = readCart();
    var next = [];
    cart.forEach(function (row) {
      if (row.id === id) {
        var q = Math.max(1, Math.min(MAX_QTY, parseInt(qty, 10) || 1));
        next.push({ id: id, qty: q });
      } else {
        next.push(row);
      }
    });
    writeCart(next);
  }

  function removeFromCart(id) {
    writeCart(readCart().filter(function (row) { return row.id !== id; }));
  }

  function clearCart() { writeCart([]); }

  function updateCartBadge() {
    var count = cartDetails().count;
    $$('[data-cart-count]').forEach(function (node) {
      node.textContent = String(count);
      node.hidden = count === 0;
    });
    $$('.cart-link').forEach(function (link) {
      link.setAttribute('aria-label', count ? 'Корзина, позиций: ' + count : 'Корзина, пусто');
    });
  }

  // Делегирование кнопок «В корзину» / «В заказ»
  document.addEventListener('click', function (event) {
    var btn = event.target.closest ? event.target.closest('[data-add]') : null;
    if (!btn) return;
    event.preventDefault();
    var id = btn.getAttribute('data-add');
    if (!byId[id]) return;
    addToCart(id, 1);
    if (btn.getAttribute('data-keep-label') !== 'true') {
      if (!btn.getAttribute('data-label-html')) btn.setAttribute('data-label-html', btn.innerHTML);
      btn.innerHTML = iconHtml('check') + 'Добавлено';
      btn.classList.add('is-added');
      window.clearTimeout(btn._addTimer);
      btn._addTimer = window.setTimeout(function () {
        btn.innerHTML = btn.getAttribute('data-label-html');
        btn.classList.remove('is-added');
      }, 1500);
    }
  });

  // Синхронизация корзины между вкладками
  window.addEventListener('storage', function (event) {
    if (event.key !== CART_KEY) return;
    updateCartBadge();
    document.dispatchEvent(new CustomEvent('premio:cart'));
  });

  /* ---------- Мобильное меню ---------- */

  function initMenu() {
    var drawer = $('[data-drawer]');
    if (!drawer) return;
    var openBtn = $('[data-menu-open]');
    var closeBtn = $('.drawer__close', drawer) || $('button[data-menu-close]', drawer);
    var lastFocus = null;

    function focusables() {
      return $$('a[href], button:not([disabled])', drawer).filter(function (node) { return !node.hidden && node.offsetParent !== null; });
    }
    function open() {
      lastFocus = document.activeElement;
      drawer.classList.add('is-open');
      drawer.removeAttribute('aria-hidden');
      if (openBtn) openBtn.setAttribute('aria-expanded', 'true');
      document.body.classList.add('menu-open');
      if (closeBtn) closeBtn.focus();
    }
    function close() {
      drawer.classList.remove('is-open');
      drawer.setAttribute('aria-hidden', 'true');
      if (openBtn) openBtn.setAttribute('aria-expanded', 'false');
      document.body.classList.remove('menu-open');
      if (lastFocus && lastFocus.focus) lastFocus.focus();
    }

    if (openBtn) openBtn.addEventListener('click', function () {
      if (drawer.classList.contains('is-open')) close(); else open();
    });
    if (closeBtn) closeBtn.addEventListener('click', close);
    drawer.addEventListener('click', function (event) {
      if (event.target === drawer || event.target.hasAttribute('data-menu-close')) close();
      if (event.target.closest && event.target.closest('a[href]')) close();
    });
    document.addEventListener('keydown', function (event) {
      if (!drawer.classList.contains('is-open')) return;
      if (event.key === 'Escape') { close(); return; }
      if (event.key === 'Tab') {
        var list = focusables();
        if (!list.length) return;
        var first = list[0], last = list[list.length - 1];
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
      }
    });
  }

  /* ---------- Появление секций ---------- */

  function initReveal() {
    var nodes = $$('.reveal');
    if (!nodes.length) return;
    if (!('IntersectionObserver' in window)) {
      nodes.forEach(function (n) { n.classList.add('is-visible'); });
      return;
    }
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (entry.isIntersecting) {
          entry.target.classList.add('is-visible');
          io.unobserve(entry.target);
        }
      });
    }, { rootMargin: '0px 0px -8% 0px', threshold: 0.06 });
    nodes.forEach(function (n) { io.observe(n); });
  }

  /* ---------- Главная: услуги, товары, отзывы ---------- */

  function addButton(item, extraClass) {
    var label = item.type === 'work' ? 'В заказ' : 'В корзину';
    return '<button class="btn btn--ghost btn--sm' + (extraClass ? ' ' + extraClass : '') + '" type="button" data-add="' + item.id + '" aria-label="' +
      esc(label + ': ' + item.name) + '">' + iconHtml('plus') + label + '</button>';
  }

  function serviceRow(item) {
    return '<li class="ledger__row">' +
      '<span class="ledger__code">' + esc(item.sku) + '</span>' +
      '<div class="ledger__body"><h3 class="ledger__name">' + esc(item.name) + '</h3><p class="ledger__desc">' + esc(item.desc) + '</p></div>' +
      '<div class="ledger__price">' + priceHtml(item, true) + '</div>' +
      addButton(item, 'ledger__add') +
      '</li>';
  }

  function productCard(item) {
    return '<article class="product-card">' +
      '<div class="product-card__media"><img src="' + esc(item.image) + '" alt="' + esc(item.imageAlt || item.name) + '" width="900" height="675" loading="lazy">' +
      '<span class="product-card__sku">' + esc(item.sku) + '</span></div>' +
      '<div class="product-card__body"><h3 class="product-card__name">' + esc(item.name) + '</h3>' +
      '<p class="product-card__desc">' + esc(item.desc) + '</p>' +
      '<div class="product-card__foot"><div>' + priceHtml(item, true) + '</div>' + addButton(item) + '</div>' +
      '</div></article>';
  }

  function reviewCard(review, index) {
    var headingId = 'review-title-' + review.id;
    return '<article class="review" data-review aria-labelledby="' + headingId + '">' +
      '<figure class="review__photo"><img src="' + esc(review.photo) + '" alt="' + esc(review.photoAlt) + '" width="900" height="675" loading="lazy">' +
      '<figcaption>' + esc(review.photoNote) + '</figcaption></figure>' +
      '<div class="review__body">' +
      '<div class="review__meta"><h3 class="review__author" id="' + headingId + '">' + esc(review.name) + '</h3>' +
      '<span class="review__rating" aria-label="Оценка ' + review.rating + ' из 5">' + iconHtml('star') + review.rating + ',0</span></div>' +
      '<p class="review__date"><time datetime="' + esc(review.dateIso) + '">' + esc(review.dateLabel) + '</time> · Яндекс Карты</p>' +
      '<p class="review__text" data-review-text>' + esc(review.text) + '</p>' +
      '<button class="review__more" type="button" data-review-more aria-expanded="false" hidden>Читать полностью</button>' +
      '</div></article>';
  }

  function refreshReview(review) {
    var text = $('[data-review-text]', review);
    var btn = $('[data-review-more]', review);
    if (!text || !btn) return;
    var open = review.getAttribute('data-open') === 'true';
    text.classList.toggle('is-clamped', !open);
    if (!open) {
      var overflowing = text.scrollHeight > text.clientHeight + 4;
      btn.hidden = !overflowing;
      if (!overflowing) text.classList.remove('is-clamped');
    } else {
      btn.hidden = false;
    }
    btn.setAttribute('aria-expanded', open ? 'true' : 'false');
    btn.textContent = open ? 'Свернуть' : 'Читать полностью';
  }

  function initReviews(scope) {
    $$('[data-review]', scope).forEach(function (review) { refreshReview(review); });
  }

  function initHome() {
    var servicesBox = $('[data-popular-services]');
    var productsBox = $('[data-popular-products]');
    var reviewsBox = $('[data-reviews]');

    if (servicesBox) {
      var popularServices = DATA.catalog.filter(function (item) { return item.type === 'work' && item.popular; });
      servicesBox.innerHTML = popularServices.map(serviceRow).join('');
    }
    if (productsBox) {
      var popularProducts = DATA.catalog.filter(function (item) { return item.type === 'part' && item.popular && item.image; }).slice(0, 4);
      productsBox.innerHTML = popularProducts.map(productCard).join('');
    }
    if (reviewsBox) {
      reviewsBox.innerHTML = DATA.reviews.map(reviewCard).join('');
    }
    mountIcons(document);
    initReviews(document);

    document.addEventListener('click', function (event) {
      var more = event.target.closest ? event.target.closest('[data-review-more]') : null;
      if (!more) return;
      var review = more.closest('[data-review]');
      if (!review) return;
      review.setAttribute('data-open', review.getAttribute('data-open') === 'true' ? 'false' : 'true');
      refreshReview(review);
    });

    var resizeTimer = null;
    window.addEventListener('resize', function () {
      window.clearTimeout(resizeTimer);
      resizeTimer = window.setTimeout(function () { initReviews(document); }, 150);
    });
    // Шрифты могут загрузиться после первого расчёта высоты
    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(function () { initReviews(document); });
    }
  }

  /* ---------- Формы: сбор, ошибки, маска телефона ---------- */

  var validators = {
    name: function (value) {
      value = String(value || '').trim();
      if (!value) return 'Укажите имя.';
      if (value.length < 2) return 'Имя слишком короткое — минимум 2 буквы.';
      if (value.length > 80) return 'Слишком длинное имя (до 80 символов).';
      return '';
    },
    phone: function (value) {
      var digits = String(value || '').replace(/\D/g, '');
      if (!digits) return 'Укажите телефон для связи.';
      if (digits.length !== 11 || digits.charAt(0) !== '7') return 'Телефон в формате +7 (999) 123-45-67.';
      return '';
    },
    consent: function (value, form) {
      return form.elements.consent && form.elements.consent.checked ? '' : 'Нужно согласие на обработку персональных данных.';
    }
  };

  function formatPhone(raw) {
    var digits = String(raw || '').replace(/\D/g, '');
    if (!digits) return '';
    if (digits.charAt(0) === '7') {
      // Повторная «7» (например, вставили номер вместе с +7 поверх маски)
      digits = digits.replace(/^7+/, '7');
      // Маска уже содержит +7, а человек по привычке начинает с 8: +7 (8 926… → +7 (926…
      if (digits.slice(0, 3) === '789') digits = '7' + digits.slice(2);
    } else if (digits.charAt(0) === '8') {
      digits = '7' + digits.slice(1);
    } else {
      digits = '7' + digits;
    }
    digits = digits.slice(0, 11);
    var out = '+7';
    if (digits.length > 1) out += ' (' + digits.slice(1, 4);
    if (digits.length >= 5) out += ') ' + digits.slice(4, 7);
    if (digits.length >= 8) out += '-' + digits.slice(7, 9);
    if (digits.length >= 10) out += '-' + digits.slice(9, 11);
    return out;
  }

  function initPhoneMask(scope) {
    $$('input[data-phone]', scope || document).forEach(function (input) {
      if (input.getAttribute('data-mask-ready') === 'true') return;
      input.setAttribute('data-mask-ready', 'true');
      input.setAttribute('inputmode', 'tel');
      input.addEventListener('focus', function () {
        if (!input.value) input.value = '+7 (';
      });
      input.addEventListener('input', function () {
        var digits = input.value.replace(/\D/g, '');
        if (!digits) { input.value = ''; return; }
        input.value = formatPhone(input.value);
      });
      input.addEventListener('blur', function () {
        if (input.value.replace(/\D/g, '').length <= 1) input.value = '';
      });
    });
  }

  function collectForm(form) {
    var data = {};
    new FormData(form).forEach(function (value, key) {
      if (typeof value === 'string') data[key] = value.trim();
    });
    data.consent = !!(form.elements.consent && form.elements.consent.checked);
    return data;
  }

  function setFieldError(form, name, message) {
    var input = form.elements[name];
    if (input && input.setAttribute) {
      if (message) input.setAttribute('aria-invalid', 'true'); else input.removeAttribute('aria-invalid');
    }
    var err = form.querySelector('[data-error-for="' + name + '"]');
    if (err) {
      err.textContent = message || '';
      err.hidden = !message;
    }
  }

  function fieldValue(form, name) {
    var input = form.elements[name];
    if (!input) return '';
    if (input.type === 'checkbox') return input.checked ? 'on' : '';
    if (typeof input.value !== 'string') return '';
    return input.value.trim();
  }

  function validate(form, spec) {
    var errors = {};
    var ok = true;
    Object.keys(spec).forEach(function (name) {
      var message = spec[name](fieldValue(form, name), form) || '';
      errors[name] = message;
      if (message) ok = false;
    });
    Object.keys(errors).forEach(function (name) { setFieldError(form, name, errors[name]); });
    // Поля, которых нет в spec, но ошибки могли остаться с прошлого раза
    $$('[data-error-for]', form).forEach(function (node) {
      var name = node.getAttribute('data-error-for');
      if (!(name in errors)) setFieldError(form, name, '');
    });
    if (!ok) {
      var first = null;
      Object.keys(errors).some(function (name) {
        if (!errors[name]) return false;
        var input = form.elements[name];
        if (input && input.focus) { first = input; return true; }
        return false;
      });
      if (first) first.focus();
    }
    return { ok: ok, errors: errors };
  }

  function initFormErrorClearing(scope) {
    $$('form', scope || document).forEach(function (form) {
      if (form.getAttribute('data-errors-ready') === 'true') return;
      form.setAttribute('data-errors-ready', 'true');
      function clear(event) {
        var target = event.target;
        if (!target || !target.name) return;
        if (form.querySelector('[data-error-for="' + target.name + '"]')) setFieldError(form, target.name, '');
      }
      form.addEventListener('input', clear);
      form.addEventListener('change', clear);
    });
  }

  function setBusy(btn, busy) {
    if (!btn) return;
    btn.disabled = !!busy;
    btn.classList.toggle('is-loading', !!busy);
    btn.setAttribute('aria-busy', busy ? 'true' : 'false');
  }

  /* ---------- Отправка заказа / заявки ---------- */

  var apiReady = false;
  var apiInfo = { email: false };

  function detectApi() {
    if (!window.fetch || location.protocol === 'file:' || !CONFIG.healthUrl) {
      apiReady = false;
      return Promise.resolve(false);
    }
    return window.fetch(CONFIG.healthUrl, { cache: 'no-store', headers: { Accept: 'application/json' } })
      .then(function (res) { return res.ok ? res.json() : null; })
      .then(function (json) {
        apiReady = !!(json && json.ok);
        apiInfo = json || { email: false };
        return apiReady;
      })
      .catch(function () { apiReady = false; return false; });
  }

  function postJson(url, payload) {
    return window.fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(payload)
    }).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (data) {
        if (!res.ok || data.ok === false) {
          var error = new Error(data.error || 'Не удалось отправить данные. Попробуйте ещё раз или позвоните нам.');
          error.status = res.status;
          throw error;
        }
        return data;
      });
    });
  }

  function itemLine(item, qty) {
    return '• ' + item.name + ' (' + item.sku + ') — ' + qty + ' × ' + (item.type === 'work' ? 'от ' : '') + formatPrice(item.price).replace(/\u00A0/g, ' ');
  }

  function buildMessage(payload) {
    var c = payload.customer || {};
    var lines = [];
    if (payload.kind === 'order') {
      lines.push('Здравствуйте! Хочу оформить заказ на сайте «Премио».');
      lines.push('');
      lines.push('Состав заказа:');
      var details = cartDetails(payload.items || []);
      details.rows.forEach(function (row) { lines.push(itemLine(row.item, row.qty)); });
      lines.push('Итого ориентировочно: ' + formatPrice(details.total).replace(/\u00A0/g, ' ') + ' (точную сумму подтвердит мастер после осмотра).');
      lines.push('');
      lines.push('Имя: ' + (c.name || '—'));
      lines.push('Телефон: ' + (c.phone || '—'));
      if (c.car) lines.push('Автомобиль: ' + c.car);
      if (c.vin) lines.push('VIN: ' + c.vin);
      if (c.contact) lines.push('Удобная связь: ' + c.contact);
      if (c.comment) lines.push('Комментарий: ' + c.comment);
      return lines.join('\n');
    }
    lines.push('Здравствуйте! Хочу записаться на осмотр в «Премио».');
    lines.push('');
    lines.push('Имя: ' + (c.name || '—'));
    lines.push('Телефон: ' + (c.phone || '—'));
    if (c.car) lines.push('Автомобиль: ' + c.car + (c.year ? ', ' + c.year + ' г.' : ''));
    if (c.serviceTitle) lines.push('Что нужно: ' + c.serviceTitle);
    if (c.dateLabel || c.date) lines.push('Желаемая дата: ' + (c.dateLabel || c.date));
    if (c.time) lines.push('Удобное время: ' + c.time);
    if (c.comment) lines.push('Комментарий: ' + c.comment);
    return lines.join('\n');
  }

  function fallbackSend(payload) {
    var text = buildMessage(payload);
    var subject = payload.kind === 'order' ? 'Заказ с сайта «Премио»' : 'Запись на осмотр — сайт «Премио»';
    if (CONFIG.sellerEmail) {
      window.location.href = 'mailto:' + CONFIG.sellerEmail + '?subject=' + encodeURIComponent(subject) + '&body=' + encodeURIComponent(text);
      return { mode: 'mailto', data: { ok: true, delivery: 'mailto', message: text } };
    }
    var number = CONFIG.whatsapp || DATA.business.whatsapp;
    var url = 'https://wa.me/' + number + '?text=' + encodeURIComponent(text);
    var win = window.open(url, '_blank');
    if (win) win.opener = null; else window.location.href = url;
    return { mode: 'whatsapp', data: { ok: true, delivery: 'whatsapp', waUrl: url, message: text } };
  }

  /*
   * Возвращает Promise<{ mode: 'api' | 'endpoint' | 'whatsapp' | 'mailto', data }>.
   * Если сервер недоступен и внешний приёмник не задан, сразу открывает
   * WhatsApp или почтовый клиент — без ожидания сети.
   */
  function submitPayload(payload) {
    if (apiReady) {
      var apiUrl = payload.kind === 'booking' ? (CONFIG.bookingApiUrl || '/api/booking') : CONFIG.apiUrl;
      return postJson(apiUrl, payload).then(function (data) {
        return { mode: 'api', data: data };
      }).catch(function (error) {
        if (error && error.status && error.status < 500) throw error;
        return fallbackSend(payload);
      });
    }
    if (CONFIG.orderEndpoint) {
      return postJson(CONFIG.orderEndpoint, payload).then(function (data) {
        return { mode: 'endpoint', data: data };
      }).catch(function (error) {
        if (error && error.status && error.status < 500) throw error;
        return fallbackSend(payload);
      });
    }
    return Promise.resolve(fallbackSend(payload));
  }

  function whatsappLink(text) {
    return 'https://wa.me/' + (CONFIG.whatsapp || DATA.business.whatsapp) + '?text=' + encodeURIComponent(text);
  }

  /* ---------- Копирование ---------- */

  document.addEventListener('click', function (event) {
    var btn = event.target.closest ? event.target.closest('[data-copy]') : null;
    if (!btn) return;
    var text = btn.getAttribute('data-copy');
    var done = function () { toast('Скопировано'); };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done).catch(function () { toast('Не удалось скопировать', 'error'); });
    } else {
      var area = document.createElement('textarea');
      area.value = text;
      area.setAttribute('readonly', '');
      area.style.position = 'fixed';
      area.style.opacity = '0';
      document.body.appendChild(area);
      area.select();
      try { document.execCommand('copy'); done(); } catch (e) { toast('Не удалось скопировать', 'error'); }
      document.body.removeChild(area);
    }
  });

  /* ---------- Запуск ---------- */

  function init() {
    mountIcons(document);
    initMenu();
    initReveal();
    updateCartBadge();
    initHome();
    initPhoneMask(document);
    initFormErrorClearing(document);
    detectApi();
  }

  window.PREMIO = {
    data: DATA,
    config: CONFIG,
    byId: byId,
    $: $, $$: $$, esc: esc,
    formatPrice: formatPrice,
    priceHtml: priceHtml,
    plural: plural,
    iconHtml: iconHtml,
    mountIcons: mountIcons,
    toast: toast,
    readCart: readCart,
    writeCart: writeCart,
    cartDetails: cartDetails,
    addToCart: addToCart,
    setQty: setQty,
    removeFromCart: removeFromCart,
    clearCart: clearCart,
    validators: validators,
    initPhoneMask: initPhoneMask,
    collectForm: collectForm,
    setFieldError: setFieldError,
    validate: validate,
    setBusy: setBusy,
    submitPayload: submitPayload,
    fallbackSend: fallbackSend,
    buildMessage: buildMessage,
    whatsappLink: whatsappLink,
    detectApi: detectApi,
    isApiReady: function () { return apiReady; },
    apiInfo: function () { return apiInfo; }
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
