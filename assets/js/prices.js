/*
 * «Премио» — страница «Услуги и товары»: фильтр по категориям, поиск, список.
 */
(function () {
  'use strict';

  var P = window.PREMIO;
  if (!P) return;
  var DATA = P.data;

  var state = { category: 'all', query: '' };
  var chipsBox, listBox, emptyBox, resultBox, searchInput;

  function normalize(value) {
    return String(value || '').toLowerCase().replace(/ё/g, 'е');
  }

  function categoryTitle(id) {
    for (var i = 0; i < DATA.categories.length; i++) {
      if (DATA.categories[i].id === id) return DATA.categories[i].title;
    }
    return '';
  }

  function matches(item, query) {
    if (!query) return true;
    var words = normalize(query).split(/\s+/).filter(Boolean);
    var hay = normalize([item.name, item.desc, item.sku, categoryTitle(item.category)].join(' '));
    return words.every(function (word) { return hay.indexOf(word) !== -1; });
  }

  function rowHtml(item) {
    var label = item.type === 'work' ? 'В заказ' : 'В корзину';
    return '<li class="ledger__row">' +
      '<span class="ledger__code">' + P.esc(item.sku) + '</span>' +
      '<div class="ledger__body"><h3 class="ledger__name">' + P.esc(item.name) + '</h3><p class="ledger__desc">' + P.esc(item.desc) + '</p></div>' +
      '<div class="ledger__price">' + P.priceHtml(item, true) + '</div>' +
      '<button class="btn btn--ghost btn--sm ledger__add" type="button" data-add="' + item.id + '" aria-label="' + P.esc(label + ': ' + item.name) + '">' +
      P.iconHtml('plus') + label + '</button>' +
      '</li>';
  }

  function renderChips() {
    var total = DATA.catalog.length;
    var html = '<button class="chip-btn" type="button" data-cat="all" aria-pressed="' + (state.category === 'all') + '">Все <span class="chip-btn__count">' + total + '</span></button>';
    DATA.categories.forEach(function (cat) {
      var count = DATA.catalog.filter(function (item) { return item.category === cat.id; }).length;
      html += '<button class="chip-btn" type="button" data-cat="' + cat.id + '" aria-pressed="' + (state.category === cat.id) + '">' +
        P.esc(cat.title) + ' <span class="chip-btn__count">' + count + '</span></button>';
    });
    chipsBox.innerHTML = html;
  }

  function setHash(category) {
    try {
      var base = window.location.pathname + window.location.search;
      window.history.replaceState(null, '', category === 'all' ? base : '#' + category);
    } catch (e) { /* file:// в некоторых браузерах */ }
  }

  function render() {
    renderChips();
    var items = DATA.catalog.filter(function (item) {
      return (state.category === 'all' || item.category === state.category) && matches(item, state.query);
    });
    var total = DATA.catalog.length;
    var empty = items.length === 0;
    listBox.innerHTML = items.map(rowHtml).join('');
    listBox.hidden = empty;
    emptyBox.hidden = !empty;
    P.mountIcons(listBox);
    if (empty) {
      resultBox.textContent = state.query
        ? 'По запросу «' + state.query + '» ничего не найдено'
        : 'В этой категории пока нет позиций';
    } else if (items.length === total) {
      resultBox.textContent = 'В каталоге ' + total + ' ' + P.plural(total, 'позиция', 'позиции', 'позиций');
    } else {
      resultBox.textContent = 'Показано ' + items.length + ' ' + P.plural(items.length, 'позиция', 'позиции', 'позиций') + ' из ' + total;
    }
  }

  function reset() {
    state.category = 'all';
    state.query = '';
    if (searchInput) searchInput.value = '';
    setHash('all');
    render();
    if (searchInput) searchInput.focus();
  }

  function init() {
    chipsBox = P.$('[data-filter-chips]');
    listBox = P.$('[data-price-list]');
    emptyBox = P.$('[data-price-empty]');
    resultBox = P.$('[data-price-result]');
    searchInput = P.$('[data-price-search]');
    if (!chipsBox || !listBox) return;

    var hash = (window.location.hash || '').replace('#', '');
    if (hash && DATA.categories.some(function (cat) { return cat.id === hash; })) {
      state.category = hash;
    }

    chipsBox.addEventListener('click', function (event) {
      var btn = event.target.closest ? event.target.closest('[data-cat]') : null;
      if (!btn) return;
      state.category = btn.getAttribute('data-cat');
      setHash(state.category);
      render();
    });

    if (searchInput) {
      searchInput.addEventListener('input', function () {
        state.query = searchInput.value.trim();
        render();
      });
    }

    var resetBtn = P.$('[data-price-reset]');
    if (resetBtn) resetBtn.addEventListener('click', reset);

    // Ссылки вида prices.html#parts работают и без перезагрузки страницы
    window.addEventListener('hashchange', function () {
      var next = (window.location.hash || '').replace('#', '');
      if (!next || !DATA.categories.some(function (cat) { return cat.id === next; })) next = 'all';
      if (next === state.category) return;
      state.category = next;
      render();
    });

    render();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
