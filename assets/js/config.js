/*
 * Настройки отправки заказов и заявок.
 *
 * 1. Основной режим — Node-сервер из этого проекта (server.js):
 *    заказы уходят на /api/order, записи на осмотр — на /api/booking;
 *    сервер отправляет их на почту из файла .env.
 * 2. Если сайт открыт как статика (без Node), сработает запасной вариант:
 *    - orderEndpoint — ссылка Formspree / FormSubmit / другого приёмника JSON;
 *    - sellerEmail   — почта магазина: откроется письмо с текстом заказа;
 *    - если ничего не заполнено — заказ откроется в WhatsApp магазина.
 */
window.PREMIO_CONFIG = {
  apiUrl: '/api/order',
  bookingApiUrl: '/api/booking',
  healthUrl: '/api/health',
  orderEndpoint: '',
  sellerEmail: '',
  whatsapp: '79262163429',
  maxQty: 20
};
