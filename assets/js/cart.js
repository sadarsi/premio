/*
 * «Премио» — корзина и оформление заказа.
 */
(function () {
  'use strict';

  var P = window.PREMIO;
  if (!P) return;

  var layout, itemsBox, emptyBox, successBox, form, submitBtn, fallbackNote;
  var showingResult = false;

  function prefersReduced() {
    return window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }

  function scrollToEl(el) {
    if (!el || !el.scrollIntoView) return;
    el.scrollIntoView({ behavior: prefersReduced() ? 'auto' : 'smooth', block: 'start' });
  }

  function thumbHtml(item) {
    if (item.image) {
      return '<img class="cart-item__thumb" src="' + P.esc(item.image) + '" alt="" width="92" height="72" loading="lazy">';
    }
    return '<span class="cart-item__thumb cart-item__thumb--empty" aria-hidden="true">' + P.iconHtml(item.type === 'work' ? 'car' : 'cart') + '</span>';
  }

  function itemHtml(row) {
    var item = row.item;
    var qty = row.qty;
    var max = P.config.maxQty || 20;
    return '<article class="cart-item" data-cart-row="' + item.id + '">' +
      thumbHtml(item) +
      '<div class="cart-item__info">' +
        '<span class="cart-item__sku">' + P.esc(item.sku) + '</span>' +
        '<h2 class="cart-item__name">' + P.esc(item.name) + '</h2>' +
        '<p class="cart-item__meta">' + (item.type === 'work' ? 'Работа' : 'Товар') + ' · ' + P.esc(item.unit) + '</p>' +
      '</div>' +
      '<div class="cart-item__qty" role="group" aria-label="Количество: ' + P.esc(item.name) + '">' +
        '<button class="qty-btn" type="button" data-qty-minus="' + item.id + '" aria-label="Уменьшить количество"' + (qty <= 1 ? ' disabled' : '') + '>' + P.iconHtml('minus') + '</button>' +
        '<span class="qty-val">' + qty + '</span>' +
        '<button class="qty-btn" type="button" data-qty-plus="' + item.id + '" aria-label="Увеличить количество"' + (qty >= max ? ' disabled' : '') + '>' + P.iconHtml('plus') + '</button>' +
      '</div>' +
      '<div class="cart-item__sum">' +
        '<span class="price">' + P.formatPrice(row.sum) + '</span>' +
        '<span class="cart-item__each">' + P.formatPrice(item.price) + ' × ' + qty + '</span>' +
      '</div>' +
      '<button class="cart-item__remove" type="button" data-remove="' + item.id + '" aria-label="Удалить: ' + P.esc(item.name) + '">' + P.iconHtml('trash') + '</button>' +
      '</article>';
  }

  function summaryHtml(details) {
    var worksSum = 0, partsSum = 0;
    details.rows.forEach(function (row) {
      if (row.item.type === 'work') worksSum += row.sum; else partsSum += row.sum;
    });
    var html = '<p class="summary-block__title">Ваш заказ</p>';
    if (details.works > 0) {
      html += '<div class="summary-row"><span>Работы · ' + details.works + ' шт.</span><span>' + P.formatPrice(worksSum) + '</span></div>';
    }
    if (details.parts > 0) {
      html += '<div class="summary-row"><span>Товары · ' + details.parts + ' шт.</span><span>' + P.formatPrice(partsSum) + '</span></div>';
    }
    html += '<div class="summary-total"><span>Итого</span><span class="price">' + P.formatPrice(details.total) + '</span></div>';
    html += '<p class="summary-note">Сумма ориентировочная. Точную стоимость мастер подтвердит после осмотра — до начала работ.</p>';
    return html;
  }

  function render() {
    if (!layout) return;
    if (showingResult) {
      emptyBox.hidden = true;
      layout.hidden = true;
      if (successBox) successBox.hidden = false;
      if (fallbackNote) fallbackNote.hidden = true;
      return;
    }
    var details = P.cartDetails();
    if (successBox) successBox.hidden = true;
    if (!details.rows.length) {
      layout.hidden = true;
      emptyBox.hidden = false;
      updateNotes();
      return;
    }
    emptyBox.hidden = true;
    layout.hidden = false;
    itemsBox.innerHTML = details.rows.map(itemHtml).join('');
    P.mountIcons(itemsBox);
    var sumBox = P.$('[data-order-summary]');
    if (sumBox) sumBox.innerHTML = summaryHtml(details);
    updateNotes();
  }

  function deliveryNoteText() {
    if (P.isApiReady()) {
      return P.apiInfo().email
        ? 'Заказ уйдёт на почту магазина. Мастер свяжется с вами в рабочее время (ежедневно, 09:00–20:00), чтобы подтвердить состав и время.'
        : 'Почта магазина пока не подключена: заказ сохранится на сервере, а мы сразу предложим продублировать его в WhatsApp.';
    }
    if (P.config.orderEndpoint) return 'Заказ отправится через форму на сайте. Мастер свяжется с вами в рабочее время.';
    if (P.config.sellerEmail) return 'Сайт работает без сервера: по кнопке откроется почтовый клиент с готовым письмом.';
    return 'Сайт работает без сервера: по кнопке откроется WhatsApp с готовым текстом заказа — останется нажать «Отправить».';
  }

  function updateNotes() {
    var note = P.$('[data-delivery-note]');
    if (note) note.textContent = deliveryNoteText();
    if (!fallbackNote) return;
    var hasItems = P.cartDetails().rows.length > 0;
    var staticMode = !P.isApiReady() && !P.config.orderEndpoint;
    var serverNoEmail = P.isApiReady() && !P.apiInfo().email;
    var show = hasItems && (staticMode || serverNoEmail);
    fallbackNote.hidden = !show;
    if (!show) {
      fallbackNote.innerHTML = '';
    } else if (staticMode) {
      fallbackNote.innerHTML = P.iconHtml('info') + '<div><strong>Сайт открыт без сервера.</strong> Заказ не уйдёт на почту автоматически: по кнопке откроется ' +
        (P.config.sellerEmail ? 'почтовый клиент' : 'WhatsApp') +
        ' с готовым текстом заказа. Корзина сохранится, пока вы не отправите сообщение.</div>';
      P.mountIcons(fallbackNote);
    } else if (serverNoEmail) {
      fallbackNote.innerHTML = P.iconHtml('info') + '<div><strong>Почта магазина пока не подключена.</strong> Заказ сохранится на сервере, а после отправки мы предложим продублировать его в WhatsApp.</div>';
      P.mountIcons(fallbackNote);
    }
  }

  function orderMessage(payload, id) {
    var message = P.buildMessage(payload);
    if (id && message.indexOf(id) === -1) message = 'Заказ № ' + id + ' с сайта «Премио»\n\n' + message;
    return message;
  }

  function orderLinesHtml(details) {
    var lines = details.rows.map(function (row) {
      return '<div class="order-success__line"><span>' + P.esc(row.item.name) + '</span><span>× ' + row.qty + '</span><span>' + P.formatPrice(row.sum) + '</span></div>';
    }).join('');
    return '<div class="order-success__lines">' + lines +
      '<div class="order-success__total"><span>Итого ориентировочно</span><span class="price">' + P.formatPrice(details.total) + '</span></div></div>';
  }

  function metaHtml(rows) {
    return '<ul class="form-success__meta">' + rows.filter(Boolean).map(function (row) {
      return '<li><span>' + P.esc(row[0]) + '</span><span>' + P.esc(row[1]) + '</span></li>';
    }).join('') + '</ul>';
  }

  function showResult(payload, snap) {
    var customer = payload.customer;
    var meta = function (id) {
      return metaHtml([
        id ? ['Номер заказа', id] : null,
        ['Имя', customer.name],
        ['Телефон', customer.phone],
        customer.car ? ['Автомобиль', customer.car] : null,
        ['Сумма', P.formatPrice(snap.details.total) + ' (ориентировочно)']
      ]);
    };

    // Если заказ принял сервер — корзина больше не нужна и очищается.
    // В запасном сценарии (WhatsApp / почта) корзину сохраняем, пока человек не отправит сообщение.
    var viaServer = payload._result.mode === 'api' || payload._result.mode === 'endpoint';
    showingResult = true;
    if (viaServer) P.clearCart();

    var html = '';
    if (viaServer) {
      var data = payload._result.data || {};
      var id = data.id || '';
      var emailSent = data.delivery === 'email';
      var message = orderMessage(payload, id);
      var actions = '';
      if (!emailSent) {
        actions += '<a class="btn btn--primary" href="' + P.esc(P.whatsappLink(message)) + '" target="_blank" rel="noopener">' + P.iconHtml('chat') + 'Продублировать в WhatsApp</a>';
      }
      actions += '<a class="btn btn--ghost" href="tel:+79262163429">' + P.iconHtml('phone') + 'Позвонить</a>';
      actions += '<button class="btn btn--quiet" type="button" data-copy="' + P.esc(message) + '">' + P.iconHtml('copy') + 'Скопировать заказ</button>';
      actions += '<a class="btn btn--ghost" href="prices.html">Вернуться в каталог</a>';
      html = '<div class="form-success">' +
        '<div class="form-success__icon">' + P.iconHtml('check') + '</div>' +
        '<h3 tabindex="-1" data-success-title style="font-size:1.45rem">' + P.esc(id ? 'Заказ № ' + id + ' принят' : 'Заказ принят') + '</h3>' +
        '<p>' + P.esc(emailSent
          ? 'Заказ отправлен на почту магазина. Мастер свяжется с вами в рабочее время (ежедневно, 09:00–20:00), уточнит детали и согласует время работ.'
          : 'Заказ сохранён на сервере. Почта магазина пока не подключена, поэтому продублируйте заказ в WhatsApp — так мастер увидит его быстрее.') + '</p>' +
        orderLinesHtml(snap.details) + meta(id) +
        '<div class="form-success__actions">' + actions + '</div>' +
        '</div>';
    } else {
      var fbData = payload._result.data || {};
      var fbMessage = fbData.message || orderMessage(payload, '');
      var isMail = payload._result.mode === 'mailto';
      var primaryHref = isMail
        ? 'mailto:' + P.config.sellerEmail + '?subject=' + encodeURIComponent('Заказ с сайта «Премио»') + '&body=' + encodeURIComponent(fbMessage)
        : (fbData.waUrl || P.whatsappLink(fbMessage));
      html = '<div class="form-success">' +
        '<div class="form-success__icon">' + P.iconHtml(isMail ? 'mail' : 'chat') + '</div>' +
        '<h3 tabindex="-1" data-success-title style="font-size:1.45rem">' + (isMail ? 'Письмо с заказом готово' : 'Осталось отправить сообщение') + '</h3>' +
        '<p>' + (isMail
          ? 'Мы открыли почтовый клиент с готовым письмом — осталось нажать «Отправить». Если окно не открылось, воспользуйтесь кнопкой ниже. Корзина сохранена, пока вы не отправите письмо.'
          : 'Мы открыли WhatsApp с готовым текстом заказа — осталось нажать «Отправить» в чате. Если чат не открылся, нажмите кнопку ниже. Корзина сохранена, пока вы не отправите сообщение.') + '</p>' +
        orderLinesHtml(snap.details) + meta('') +
        '<div class="form-success__actions">' +
          '<a class="btn btn--primary" href="' + P.esc(primaryHref) + '"' + (isMail ? '' : ' target="_blank" rel="noopener"') + '>' + P.iconHtml(isMail ? 'mail' : 'chat') + (isMail ? 'Открыть письмо' : 'Открыть WhatsApp') + '</a>' +
          '<button class="btn btn--quiet" type="button" data-copy="' + P.esc(fbMessage) + '">' + P.iconHtml('copy') + 'Скопировать текст заказа</button>' +
          '<button class="btn btn--ghost" type="button" data-back-to-cart>Вернуться к заказу</button>' +
          '<button class="btn btn--ghost" type="button" data-clear-cart>Очистить корзину</button>' +
        '</div>' +
        '</div>';
    }

    successBox.innerHTML = html;
    P.mountIcons(successBox);
    layout.hidden = true;
    emptyBox.hidden = true;
    successBox.hidden = false;
    var title = successBox.querySelector('[data-success-title]');
    if (title) title.focus({ preventScroll: true });
    scrollToEl(successBox);
    P.toast(viaServer ? 'Заказ отправлен' : 'Осталось отправить сообщение');
  }

  function init() {
    form = P.$('[data-order-form]');
    if (!form) return;
    layout = P.$('[data-cart-layout]');
    itemsBox = P.$('[data-cart-items]');
    emptyBox = P.$('[data-cart-empty]');
    successBox = P.$('[data-order-success]');
    submitBtn = P.$('[data-order-submit]');
    fallbackNote = P.$('[data-fallback-note]');

    P.initPhoneMask(form);
    P.initPhoneMask(emptyBox || document);

    // Количество и удаление
    itemsBox.addEventListener('click', function (event) {
      var target = event.target.closest ? event.target.closest('button') : null;
      if (!target) return;
      var cart = P.readCart();
      var find = function (id) {
        for (var i = 0; i < cart.length; i++) { if (cart[i].id === id) return cart[i]; }
        return null;
      };
      var id, row;
      if ((id = target.getAttribute('data-qty-minus'))) {
        row = find(id);
        if (row && row.qty > 1) P.setQty(id, row.qty - 1);
      } else if ((id = target.getAttribute('data-qty-plus'))) {
        row = find(id);
        if (row) {
          if (row.qty >= (P.config.maxQty || 20)) {
            P.toast('Больше ' + (P.config.maxQty || 20) + ' шт. одной позиции — уточните объём по телефону.', 'error');
          } else {
            P.setQty(id, row.qty + 1);
          }
        }
      } else if ((id = target.getAttribute('data-remove'))) {
        var item = P.byId[id];
        P.removeFromCart(id);
        if (item) P.toast('Удалено: ' + item.name);
      }
    });

    // Очистка корзины и возврат к заказу из панели результата
    document.addEventListener('click', function (event) {
      var clearBtn = event.target.closest ? event.target.closest('[data-clear-cart]') : null;
      if (clearBtn) {
        showingResult = false;
        P.clearCart();
        P.toast('Корзина очищена');
        return;
      }
      var backBtn = event.target.closest ? event.target.closest('[data-back-to-cart]') : null;
      if (backBtn) {
        showingResult = false;
        render();
        scrollToEl(layout);
      }
    });

    document.addEventListener('premio:cart', render);

    form.addEventListener('submit', function (event) {
      event.preventDefault();
      var details = P.cartDetails();
      if (!details.rows.length) {
        P.toast('Корзина пуста — добавьте услуги или товары из каталога.', 'error');
        showingResult = false;
        render();
        return;
      }
      var data = P.collectForm(form);
      var spec = {
        name: P.validators.name,
        phone: P.validators.phone,
        consent: P.validators.consent,
        car: function (value) { return value.length > 120 ? 'Слишком длинная строка (до 120 символов).' : ''; },
        vin: function (value) {
          if (!value) return '';
          var v = value.replace(/\s+/g, '').toUpperCase();
          return /^[A-Z0-9]{5,20}$/.test(v) ? '' : 'Проверьте VIN: обычно это 17 латинских букв и цифр.';
        },
        comment: function (value) { return value.length > 1000 ? 'Комментарий длиннее 1000 символов.' : ''; }
      };
      var result = P.validate(form, spec);
      if (!result.ok) {
        P.toast('Проверьте выделенные поля', 'error');
        return;
      }

      var payload = {
        kind: 'order',
        source: 'cart',
        items: P.readCart(),
        customer: {
          name: data.name,
          phone: data.phone,
          car: data.car || '',
          vin: (data.vin || '').replace(/\s+/g, '').toUpperCase(),
          contact: data.contact || '',
          comment: data.comment || ''
        },
        page: window.location.pathname
      };
      var snap = { details: P.cartDetails(payload.items) };

      P.setBusy(submitBtn, true);
      P.submitPayload(payload).then(function (res) {
        P.setBusy(submitBtn, false);
        payload._result = res;
        showResult(payload, snap);
      }).catch(function (error) {
        P.setBusy(submitBtn, false);
        P.toast((error && error.message) || 'Не удалось отправить заказ. Попробуйте ещё раз или позвоните: +7 (926) 216-34-29.', 'error');
      });
    });

    render();
    updateNotes();
    if (P.detectApi) P.detectApi().then(updateNotes);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
