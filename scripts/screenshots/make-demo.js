// Builds a made-up projects folder and Claude Code chat files for the README screenshots.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const base = __dirname;
const root = path.join(base, 'Проекты');
const data = path.join(base, 'claude');
fs.rmSync(root, { recursive: true, force: true });
fs.rmSync(data, { recursive: true, force: true });

const write = (file, text = '') => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
};

// projects: [relative path, files that make it what it is]
const projects = {
  'Интернет-магазин': {
    'package.json': JSON.stringify({ name: 'shop', version: '1.4.0', scripts: { dev: 'vite' } }, null, 2) + '\n',
    'README.md': '# Интернет-магазин\n\nВитрина, корзина и оплата.\n',
    '.env.example': 'PAYMENT_KEY=\nCDEK_TOKEN=\n',
    'src/cart.ts': `import { Product } from './catalog';

export interface CartLine {
  product: Product;
  count: number;
}

/** Сумма корзины со скидкой: промокод действует только на товары без акции. */
export function cartTotal(lines: CartLine[], promoPercent = 0): number {
  let total = 0;
  for (const { product, count } of lines) {
    const price = product.salePrice ?? product.price;
    const promo = product.salePrice ? 0 : promoPercent;
    total += Math.round(price * count * (1 - promo / 100));
  }
  return total;
}

export function cartCount(lines: CartLine[]): number {
  return lines.reduce((sum, line) => sum + line.count, 0);
}
`,
    'src/catalog.ts': 'export interface Product {\n  id: string;\n  title: string;\n  price: number;\n  salePrice?: number;\n}\n',
    'src/delivery.ts': 'export const deliveryServices = [\'СДЭК\', \'Почта России\', \'Самовывоз\'];\n',
    'src/App.tsx': 'export default function App() {\n  return null;\n}\n',
  },
  'Telegram-бот доставки': { 'package.json': '{ "name": "delivery-bot" }\n', 'bot.ts': '' },
  'Парсер цен': { 'requirements.txt': 'requests\nopenpyxl\n', 'main.py': '' },
  'Сайт-портфолио': { 'index.html': '', 'style.css': '' },
  'Работа/Пекарня': { 'Меню.xlsx': '', 'Пост ВК.docx': '' },
  'Работа/CRM для салона': { 'package.json': '{ "name": "salon-crm" }\n' },
  'Учёба/Курсовая по экономике': { 'Курсовая.docx': '' },
  'Домашние дела': { 'Смета ремонта.xlsx': '' },
  'Мобильное приложение': { 'package.json': '{ "name": "mobile" }\n' },
};
for (const [rel, files] of Object.entries(projects)) {
  for (const [name, text] of Object.entries(files)) write(path.join(root, rel, name), text);
}

const MIN = 60 * 1000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const now = Date.now();

// [project, how long ago, title, user, assistant, user, assistant, ...]
const chats = [
  ['Интернет-магазин', 4 * MIN, 'Корзина не пересчитывает скидку',
    'При изменении количества товара в корзине скидка по промокоду не пересчитывается. Разберись.',
    'Нашёл: сумма считается один раз при применении промокода. Перенёс расчёт в cartTotal, теперь он вызывается при каждом изменении корзины. Заодно промокод больше не действует на товары, которые уже по акции.',
    'Отлично, а тесты есть?',
    'Добавил три теста: смена количества, удаление товара и товар по акции. Все проходят.'],
  ['Интернет-магазин', 3 * HOUR, 'Сравнить наши цены с Озоном и Wildberries',
    'Сделай таблицу: наши цены против Озона и Wildberries по топ-50 товарам.',
    'Готово, таблица в prices.xlsx. В 12 позициях мы дороже Озона больше чем на 10%, по остальным держимся в рынке. Самый большой разрыв у кофемашины: 18%.'],
  ['Интернет-магазин', 1 * DAY + 2 * HOUR, 'Интеграция с СДЭК',
    'Подключи расчёт доставки СДЭК в оформлении заказа.',
    'Подключил API СДЭК: стоимость и срок считаются по городу и весу корзины, пункты выдачи показываются на карте.'],
  ['Интернет-магазин', 4 * DAY, 'Письма о брошенной корзине',
    'Хочу напоминать письмом, если человек положил товар в корзину и ушёл.',
    'Сделал: через 3 часа после последнего действия уходит письмо с товарами из корзины и кнопкой «Вернуться к заказу».'],
  ['Telegram-бот доставки', 50 * MIN, 'Статусы заказов из API Озона',
    'Бот должен присылать клиенту статус заказа, когда Озон меняет его в API.',
    'Сделал опрос API Озона раз в 5 минут: при смене статуса бот пишет клиенту «Заказ передан в доставку» и ссылку на отслеживание.'],
  ['Telegram-бот доставки', 2 * DAY, 'Оплата через ЮKassa',
    'Добавь оплату заказа прямо в боте.',
    'Подключил ЮKassa: бот присылает кнопку «Оплатить», после оплаты заказ сразу уходит на сборку.'],
  ['Парсер цен', 5 * HOUR, 'Сбор цен с Озона по расписанию',
    'Нужно каждое утро забирать цены с Озона по списку артикулов и складывать в таблицу.',
    'Готово: скрипт берёт артикулы из artikuly.txt, в 7:00 собирает цены и дописывает столбец с сегодняшней датой в prices.xlsx.'],
  ['Сайт-портфолио', 6 * DAY, 'Тёмная тема и плавная прокрутка',
    'Сделай переключатель тёмной темы и плавную прокрутку к разделам.',
    'Добавил переключатель в шапку, тема запоминается. Прокрутка к разделам плавная.'],
  ['Сайт-портфолио', 9 * DAY, 'SEO для главной страницы',
    'Что поправить на главной для поисковиков?',
    'Добавил заголовки, описание, разметку для соцсетей и карту сайта.'],
  ['Работа/Пекарня', 2 * HOUR, 'Пост во ВКонтакте про новые круассаны',
    'Напиши пост про новые круассаны с фисташкой, коротко и тепло.',
    'Вот вариант: «Хрустящие снаружи, нежные внутри — у нас новые круассаны с фисташковым кремом. Ждём вас с утра, пока тёплые!»'],
  ['Работа/Пекарня', 3 * DAY, 'Продавать выпечку через Озон',
    'Можно ли продавать нашу выпечку через Озон Fresh?',
    'Можно, но для свежей выпечки нужен договор поставки и маркировка со сроком годности. Расписал шаги и примерные комиссии.'],
  ['Работа/CRM для салона', 1 * DAY, 'Онлайн-запись клиентов',
    'Сделай запись клиентов на свободное время мастера.',
    'Сделал страницу записи: клиент выбирает услугу, мастера и свободное окно, мастер получает уведомление.'],
  ['Работа/CRM для салона', 8 * DAY, 'Отчёт по мастерам за месяц',
    'Нужен отчёт: сколько клиентов и выручки у каждого мастера за месяц.',
    'Добавил отчёт с выгрузкой в Excel.'],
  ['Учёба/Курсовая по экономике', 5 * DAY, 'Структура курсовой',
    'Помоги составить план курсовой про малый бизнес в регионах.',
    'Предлагаю три главы: теория, анализ статистики по регионам и меры поддержки.'],
  ['Учёба/Курсовая по экономике', 12 * DAY, 'Список литературы по ГОСТ',
    'Оформи список литературы по ГОСТ.',
    'Оформил 24 источника по ГОСТ Р 7.0.100.'],
  ['Домашние дела', 7 * DAY, 'Подбор робота-пылесоса',
    'Подбери робот-пылесос до 30 тысяч для квартиры с котом.',
    'Три варианта с турбощёткой против шерсти. Лучший по цене сейчас на Озоне со скидкой, второй — в DNS.'],
  ['Домашние дела', 15 * DAY, 'Смета на ремонт ванной',
    'Посчитай смету на ремонт ванной 4 кв. м.',
    'Смета в файле: материалы около 120 тысяч, работа около 90.'],
];

const slug = folder => folder.replace(/[^A-Za-z0-9]/g, '-');
for (const [rel, ago, title, ...messages] of chats) {
  const cwd = path.join(root, rel);
  const id = crypto.randomUUID();
  const when = now - ago;
  const lines = [];
  let parent = null;
  messages.forEach((text, i) => {
    const uuid = crypto.randomUUID();
    const rec = {
      parentUuid: parent,
      isSidechain: false,
      userType: 'external',
      cwd,
      sessionId: id,
      version: '2.1.319',
      type: i % 2 === 0 ? 'user' : 'assistant',
      message:
        i % 2 === 0
          ? { role: 'user', content: text }
          : { role: 'assistant', content: [{ type: 'text', text }] },
      uuid,
      timestamp: new Date(when - (messages.length - i) * MIN).toISOString(),
    };
    lines.push(JSON.stringify(rec));
    parent = uuid;
  });
  lines.push(JSON.stringify({ type: 'ai-title', aiTitle: title, sessionId: id }));
  const file = path.join(data, 'projects', slug(cwd), `${id}.jsonl`);
  write(file, lines.join('\n') + '\n');
  fs.utimesSync(file, new Date(when), new Date(when));
}
console.log(JSON.stringify({ root, data, chats: chats.length }));
