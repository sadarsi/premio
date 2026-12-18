/*
 * Контурные иконки «Премио». Один набор: 24×24, stroke 1.6, без заливок и эмодзи.
 */
(function (root) {
  'use strict';

  var base = 'xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"';

  var ICONS = {
    phone: '<svg ' + base + '><path d="M6.6 3.8 9 4.3l1.2 3.4-1.7 1.6a12.6 12.6 0 0 0 6.2 6.2l1.6-1.7 3.4 1.2.5 2.4a1.6 1.6 0 0 1-1.6 1.9C11 19.3 4.7 13 4.7 5.4a1.6 1.6 0 0 1 1.9-1.6Z"/></svg>',
    cart: '<svg ' + base + '><path d="M5 8h14l-1.2 11.2a1 1 0 0 1-1 .8H7.2a1 1 0 0 1-1-.8L5 8Z"/><path d="M9 8V6.5a3 3 0 0 1 6 0V8"/></svg>',
    'arrow-right': '<svg ' + base + '><path d="M4 12h15"/><path d="m13 6 6 6-6 6"/></svg>',
    'arrow-left': '<svg ' + base + '><path d="M20 12H5"/><path d="m11 6-6 6 6 6"/></svg>',
    external: '<svg ' + base + '><path d="M7 17 17 7"/><path d="M9 7h8v8"/></svg>',
    plus: '<svg ' + base + '><path d="M12 5v14M5 12h14"/></svg>',
    minus: '<svg ' + base + '><path d="M5 12h14"/></svg>',
    close: '<svg ' + base + '><path d="m6 6 12 12M18 6 6 18"/></svg>',
    check: '<svg ' + base + '><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>',
    trash: '<svg ' + base + '><path d="M4 7h16"/><path d="M9 7V4.8h6V7"/><path d="m6.5 7 .8 12.2h9.4L17.5 7"/><path d="M10 11v4.5M14 11v4.5"/></svg>',
    pin: '<svg ' + base + '><path d="M12 21s7-5.6 7-11a7 7 0 1 0-14 0c0 5.4 7 11 7 11Z"/><circle cx="12" cy="10" r="2.5"/></svg>',
    clock: '<svg ' + base + '><circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/></svg>',
    chat: '<svg ' + base + '><path d="M4.5 6.5h15v10h-7.2L8 20v-3.5H4.5v-10Z"/><path d="M8.5 10.5h7M8.5 13h4.5"/></svg>',
    send: '<svg ' + base + '><path d="m21 4-9.5 16-2.2-6.3L3 11.5 21 4Z"/><path d="m9.3 13.7 5.2-4.7"/></svg>',
    copy: '<svg ' + base + '><rect x="8.5" y="8.5" width="11" height="11" rx="1"/><path d="M15.5 8.5v-3a1 1 0 0 0-1-1h-9a1 1 0 0 0-1 1v9a1 1 0 0 0 1 1h3"/></svg>',
    mail: '<svg ' + base + '><rect x="3.5" y="5.5" width="17" height="13" rx="1"/><path d="m4 7 8 6 8-6"/></svg>',
    route: '<svg ' + base + '><circle cx="6" cy="18" r="2"/><circle cx="18" cy="6" r="2"/><path d="M8 18h5a3.5 3.5 0 0 0 0-7h-2a3.5 3.5 0 0 1 0-7h5"/></svg>',
    car: '<svg ' + base + '><path d="M4 16v-3.2L6.2 8h11.6L20 12.8V16"/><path d="M3 16h18v3h-3v-3M6 16v3H3v-3"/><path d="M6.2 8h11.6l.9 3.2H5.3L6.2 8Z"/><circle cx="7.5" cy="13.2" r=".6"/><circle cx="16.5" cy="13.2" r=".6"/></svg>',
    info: '<svg ' + base + '><circle cx="12" cy="12" r="8.5"/><path d="M12 11v5M12 7.8v.2"/></svg>',
    chevron: '<svg ' + base + '><path d="m6 9 6 6 6-6"/></svg>',
    search: '<svg ' + base + '><circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.5 4.5"/></svg>',
    star: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" focusable="false"><path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2L12 17.3l-5.6 2.9 1.1-6.2L3 9.6l6.2-.9L12 3Z"/></svg>'
  };

  function icon(name) {
    return ICONS[name] || '';
  }

  function mount(rootEl) {
    var scope = rootEl || document;
    var nodes = scope.querySelectorAll('[data-icon]');
    for (var i = 0; i < nodes.length; i++) {
      var node = nodes[i];
      var name = node.getAttribute('data-icon');
      var svg = ICONS[name];
      if (svg) {
        node.innerHTML = svg;
        node.classList.add('ico--ready');
      }
    }
  }

  root.PREMIO_ICONS = { get: icon, mount: mount };
})(window);
