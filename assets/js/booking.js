/*
 * «Премио» — запись на осмотр: формы на главной и на странице booking.html.
 */
(function () {
  'use strict';

  var P = window.PREMIO;
  if (!P) return;
  var DATA = P.data;

  function pad(n) { return String(n).padStart(2, '0'); }

  function todayIso() {
    var d = new Date();
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }

  function formatDateLabel(iso) {
    if (!iso) return '';
    var parts = String(iso).split('-');
    if (parts.length !== 3) return iso;
    var d = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
    try {
      return d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' }).replace(/\s*г\.$/, '');
    } catch (e) { return iso; }
  }

  function fillServices(select) {
    var works = DATA.catalog.filter(function (item) { return item.type === 'work'; });
    var html = '<option value="consult">Подскажите, что нужно</option><optgroup label="Работы и услуги">';
    works.forEach(function (item) {
      html += '<option value="' + item.id + '">' + P.esc(item.name) + '</option>';
    });
    html += '</optgroup><optgroup label="Другое"><option value="other">Другое — опишу в комментарии</option></optgroup>';
    select.innerHTML = html;
    try {
      var wanted = new URLSearchParams(window.location.search).get('service');
      if (wanted) {
        var exists = Array.prototype.some.call(select.options, function (opt) { return opt.value === wanted; });
        if (exists) select.value = wanted;
      }
    } catch (e) { /* старые браузеры */ }
  }

  function deliveryText() {
    if (P.isApiReady()) {
      return P.apiInfo().email
        ? 'Заявка уйдёт на почту магазина. Мастер свяжется с вами в рабочее время: ежедневно, 09:00–20:00.'
        : 'Почта магазина пока не подключена: заявка сохранится на сервере, а мы сразу предложим продублировать её в WhatsApp.';
    }
    if (P.config.orderEndpoint) return 'Заявка отправится через форму на сайте. Мастер свяжется с вами в рабочее время.';
    if (P.config.sellerEmail) return 'Сайт работает без сервера: по кнопке откроется почтовый клиент с готовым письмом.';
    return 'Сайт работает без сервера: по кнопке откроется WhatsApp с готовым текстом заявки — останется нажать «Отправить».';
  }

  function updateDeliveryNotes() {
    P.$$('[data-delivery-note]').forEach(function (note) {
      if (note.getAttribute('data-locked') === 'true') return;
      note.textContent = deliveryText();
    });
  }

  function successHtml(customer, res) {
    var data = res.data || {};
    var mode = res.mode;
    var id = data.id || '';
    var message = data.message || P.buildMessage({ kind: 'booking', customer: customer });
    if (id && message.indexOf(id) === -1) message = 'Заявка № ' + id + ' с сайта «Премио»\n\n' + message;

    var viaServer = mode === 'api' || mode === 'endpoint';
    var emailSent = viaServer && data.delivery === 'email';
    var heading, text, actions = [];

    if (viaServer) {
      heading = id ? 'Заявка № ' + id + ' принята' : 'Заявка принята';
      text = emailSent
        ? 'Мы получили заявку и отправили её на почту магазина. Мастер свяжется с вами в рабочее время (ежедневно, 09:00–20:00), чтобы уточнить детали и подтвердить время осмотра.'
        : 'Заявка сохранена на сервере. Почта магазина пока не подключена, поэтому продублируйте заявку в WhatsApp — так мастер увидит её быстрее.';
      if (!emailSent) {
        actions.push('<a class="btn btn--primary" href="' + P.esc(P.whatsappLink(message)) + '" target="_blank" rel="noopener">' + P.iconHtml('chat') + 'Продублировать в WhatsApp</a>');
      }
      actions.push('<a class="btn btn--ghost" href="tel:+79262163429">' + P.iconHtml('phone') + 'Позвонить</a>');
      actions.push('<button class="btn btn--quiet" type="button" data-copy="' + P.esc(message) + '">' + P.iconHtml('copy') + 'Скопировать текст</button>');
    } else if (mode === 'mailto') {
      heading = 'Письмо с заявкой готово';
      text = 'Мы открыли почтовый клиент с готовым письмом — осталось нажать «Отправить». Если окно не открылось, воспользуйтесь кнопкой ниже.';
      var mailto = 'mailto:' + P.config.sellerEmail + '?subject=' + encodeURIComponent('Запись на осмотр — сайт «Премио»') + '&body=' + encodeURIComponent(message);
      actions.push('<a class="btn btn--primary" href="' + P.esc(mailto) + '">' + P.iconHtml('mail') + 'Открыть письмо</a>');
      actions.push('<button class="btn btn--quiet" type="button" data-copy="' + P.esc(message) + '">' + P.iconHtml('copy') + 'Скопировать текст</button>');
      actions.push('<a class="btn btn--ghost" href="tel:+79262163429">' + P.iconHtml('phone') + 'Позвонить</a>');
    } else {
      heading = 'Осталось отправить сообщение';
      text = 'Мы открыли WhatsApp с готовым текстом заявки — осталось нажать «Отправить» в чате. Если чат не открылся, нажмите кнопку ниже.';
      actions.push('<a class="btn btn--primary" href="' + P.esc(data.waUrl || P.whatsappLink(message)) + '" target="_blank" rel="noopener">' + P.iconHtml('chat') + 'Открыть WhatsApp</a>');
      actions.push('<button class="btn btn--quiet" type="button" data-copy="' + P.esc(message) + '">' + P.iconHtml('copy') + 'Скопировать текст</button>');
      actions.push('<a class="btn btn--ghost" href="tel:+79262163429">' + P.iconHtml('phone') + 'Позвонить</a>');
    }

    var meta = [];
    if (id) meta.push(['Номер заявки', id]);
    meta.push(['Имя', customer.name]);
    meta.push(['Телефон', customer.phone]);
    meta.push(['Автомобиль', customer.car + (customer.year ? ', ' + customer.year + ' г.' : '')]);
    if (customer.serviceTitle) meta.push(['Что нужно', customer.serviceTitle]);
    var when = [customer.dateLabel, customer.time].filter(Boolean).join(', ');
    if (when) meta.push(['Когда удобно', when]);

    var metaHtml = meta.map(function (row) {
      return '<li><span>' + P.esc(row[0]) + '</span><span>' + P.esc(row[1]) + '</span></li>';
    }).join('');

    return '<div class="form-success">' +
      '<div class="form-success__icon">' + P.iconHtml('check') + '</div>' +
      '<h3 tabindex="-1" data-success-title>' + P.esc(heading) + '</h3>' +
      '<p>' + P.esc(text) + '</p>' +
      '<ul class="form-success__meta">' + metaHtml + '</ul>' +
      '<div class="form-success__actions">' + actions.join('') + '</div>' +
      '</div>';
  }

  function showSuccess(form, customer, res) {
    form.innerHTML = successHtml(customer, res);
    P.mountIcons(form);
    var title = form.querySelector('[data-success-title]');
    var card = form.closest('.form-card') || form;
    if (title) {
      title.focus({ preventScroll: true });
    }
    card.scrollIntoView({ behavior: 'smooth', block: 'center' });
    // Если пользователь в вотсап-сценарии вернулся на вкладку — подскажем, что делать дальше
    P.toast(res.mode === 'api' || res.mode === 'endpoint' ? 'Заявка отправлена' : 'Осталось отправить сообщение');
  }

  function initForm(form) {
    var select = form.querySelector('[data-service-select]');
    if (select) fillServices(select);

    var dateInput = form.querySelector('input[name="date"]');
    if (dateInput) {
      dateInput.min = todayIso();
      dateInput.addEventListener('focus', function () { dateInput.min = todayIso(); });
    }

    form.addEventListener('submit', function (event) {
      event.preventDefault();
      var data = P.collectForm(form);

      var spec = {
        name: P.validators.name,
        phone: P.validators.phone,
        car: function (value) {
          value = String(value || '').trim();
          if (value.length < 2) return 'Напишите марку и модель автомобиля.';
          if (value.length > 120) return 'Слишком длинная строка (до 120 символов).';
          return '';
        },
        consent: P.validators.consent
      };
      if (form.elements.date) {
        spec.date = function (value) {
          if (!value) return '';
          return value < todayIso() ? 'Дата уже прошла — выберите сегодня или позже.' : '';
        };
      }
      if (form.elements.year) {
        spec.year = function (value) {
          if (!value) return '';
          if (!/^(19|20)\d{2}$/.test(value)) return 'Год — четырьмя цифрами, например 2014.';
          var y = Number(value);
          var max = new Date().getFullYear() + 1;
          if (y < 1950 || y > max) return 'Проверьте год выпуска.';
          return '';
        };
      }

      var result = P.validate(form, spec);
      if (!result.ok) {
        P.toast('Проверьте выделенные поля', 'error');
        return;
      }

      var service = data.service || 'consult';
      var serviceTitle = '';
      if (select && select.selectedIndex >= 0) {
        serviceTitle = select.options[select.selectedIndex].textContent.trim();
      }
      if (!serviceTitle) serviceTitle = 'Подскажите, что нужно';

      var customer = {
        name: data.name,
        phone: data.phone,
        car: data.car,
        year: data.year || '',
        service: service,
        serviceTitle: serviceTitle,
        date: data.date || '',
        dateLabel: formatDateLabel(data.date || ''),
        time: data.time || '',
        comment: data.comment || ''
      };

      var payload = {
        kind: 'booking',
        source: form.getAttribute('data-source') || 'booking',
        customer: customer,
        page: window.location.pathname
      };

      var submitBtn = form.querySelector('button[type="submit"]');
      P.setBusy(submitBtn, true);
      P.submitPayload(payload).then(function (res) {
        P.setBusy(submitBtn, false);
        showSuccess(form, customer, res);
      }).catch(function (error) {
        P.setBusy(submitBtn, false);
        P.toast((error && error.message) || 'Не удалось отправить заявку. Позвоните нам: +7 (926) 216-34-29.', 'error');
      });
    });
  }

  function init() {
    P.$$('form[data-booking-form]').forEach(initForm);
    updateDeliveryNotes();
    if (P.detectApi) P.detectApi().then(updateDeliveryNotes);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
