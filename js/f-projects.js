/* GLASSES AI — Projects (multi-file artifacts), local template generator and static-analysis based editing.
   NOTE: this is NOT a neural network. It is a deterministic template engine used while no AI backend is connected.
   When a backend is connected (Settings → AI Backend) the Provider returns real model output in the same {files:[…]} shape. */
(() => {
'use strict';
const { Storage, uid } = GL;
const U = GL.U;

const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const hasCyr = s => /[а-яіїєґ]/i.test(s);
const slug = s => (s || 'project').toLowerCase().replace(/[^a-z0-9а-яіїєґ]+/gi, '-').replace(/^-+|-+$/g, '').slice(0, 32) || 'project';

/* ═══════════ Projects store ═══════════ */
const Projects = {
  map: null,
  load() { if (!this.map) this.map = Storage.get('projects', {}) || {}; return this.map; },
  save() { Storage.set('projects', this.map); },
  get(id) { return this.load()[id] || null; },
  put(p) { this.load()[p.id] = p; this.save(); return p; },
  create({ name, title, desc, kind, template, files }) {
    const p = { id: uid(), name, title, desc, kind, template, files, version: 1, snaps: {}, created: Date.now(), updated: Date.now() };
    return this.put(p);
  },
  /** Replace files, keeping a snapshot of the previous version so regenerate can revert. */
  update(p, files, note) {
    p.snaps[p.version] = p.files.map(f => ({ ...f }));
    const keys = Object.keys(p.snaps).map(Number).sort((a, b) => a - b);
    while (keys.length > 8) delete p.snaps[keys.shift()];
    p.version++; p.files = files; p.updated = Date.now(); p.note = note || '';
    this.save(); return p;
  },
  revertTo(p, v) { if (p.snaps[v]) { p.files = p.snaps[v].map(f => ({ ...f })); p.version = v; delete p.snaps[v]; this.save(); } },
  size(p) { return p.files.reduce((n, f) => n + U.bytes(f.content), 0); },
  file(p, name) { return p.files.find(f => f.name === name); },
  isWeb(p) { return !!Projects.file(p, 'index.html'); }
};

/* ═══════════ Template engine ═══════════ */
const COLORS = [
  [/червон|red\b/i, '#d6403a'], [/помаранч|orange/i, '#f08a24'], [/жовт|yellow/i, '#e6b422'], [/зелен|green/i, '#2f9e63'], [/блакит|бірюз|cyan|teal/i, '#14a3b8'],
  [/син|blue/i, '#2f6bff'], [/фіолет|purple|violet/i, '#7a4dff'], [/рожев|pink/i, '#e5559a'], [/золот|gold/i, '#b8923b'], [/чорн|black/i, '#111111'], [/коричнев|brown/i, '#8a5a3c']
];
const pickColor = (t, d) => { const hx = /#[0-9a-f]{6}\b/i.exec(t); if (hx) return hx[0]; for (const [re, c] of COLORS) if (re.test(t)) return c; return d; };
const quotedName = t => { const m = /[«"“]([^»"”]{2,40})[»"”]/.exec(t); return m ? m[1].trim() : null; };

const baseCss = (accent, serif) => `/* Design tokens */
:root{
  --accent:${accent};
  --bg:#fbf9f6; --surface:#ffffff; --surface-2:#f3efe9; --text:#1c1a18; --muted:#6c665e; --line:rgba(0,0,0,.1);
  --radius:20px; --maxw:1120px; --font:Inter,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif; --head:${serif ? 'Georgia,"Times New Roman",serif' : 'var(--font)'};
}
@media (prefers-color-scheme:dark){:root:not([data-theme=light]){--bg:#121110;--surface:#1b1a18;--surface-2:#242220;--text:#f3f0ec;--muted:#a39d94;--line:rgba(255,255,255,.12)}}
:root[data-theme=dark]{--bg:#121110;--surface:#1b1a18;--surface-2:#242220;--text:#f3f0ec;--muted:#a39d94;--line:rgba(255,255,255,.12)}
*{box-sizing:border-box}
html{scroll-behavior:smooth}
body{margin:0;font:400 16px/1.6 var(--font);background:var(--bg);color:var(--text);-webkit-font-smoothing:antialiased}
img,svg{max-width:100%}
a{color:inherit}
.wrap{width:min(var(--maxw),100% - 40px);margin-inline:auto}
.btn{display:inline-flex;align-items:center;justify-content:center;gap:8px;min-height:46px;padding:0 24px;border-radius:999px;border:1px solid transparent;background:var(--accent);color:#fff;font:600 15px var(--font);text-decoration:none;cursor:pointer;transition:transform .2s,box-shadow .2s,opacity .2s}
.btn:hover{transform:translateY(-2px);box-shadow:0 10px 24px -10px var(--accent)}
.btn.ghost{background:transparent;color:var(--text);border-color:var(--line);box-shadow:none}
/* Header */
.site-header{position:sticky;top:0;z-index:20;backdrop-filter:blur(14px) saturate(1.3);-webkit-backdrop-filter:blur(14px) saturate(1.3);background:color-mix(in srgb,var(--bg) 78%,transparent);border-bottom:1px solid var(--line)}
.nav{display:flex;align-items:center;gap:18px;height:66px}
.brand{font:700 21px var(--head);text-decoration:none;letter-spacing:-.01em;margin-right:auto}
.brand span{color:var(--accent)}
.nav ul{display:flex;gap:26px;list-style:none;margin:0;padding:0}
.nav ul a{text-decoration:none;color:var(--muted);font-weight:500;font-size:15px;transition:color .2s}
.nav ul a:hover{color:var(--text)}
.icon-btn{width:42px;height:42px;border-radius:50%;border:1px solid var(--line);background:var(--surface);color:var(--text);cursor:pointer;display:grid;place-items:center;font-size:17px}
.burger{display:none}
@media (max-width:760px){
  .burger{display:grid}
  .nav ul{position:absolute;left:0;right:0;top:66px;flex-direction:column;gap:0;background:var(--bg);border-bottom:1px solid var(--line);max-height:0;overflow:hidden;transition:max-height .3s}
  .nav ul.open{max-height:360px}
  .nav ul a{display:block;padding:15px 20px}
}
/* Sections */
section{padding:clamp(56px,9vw,104px) 0}
.eyebrow{font:600 12.5px var(--font);letter-spacing:.14em;text-transform:uppercase;color:var(--accent)}
h1,h2,h3{font-family:var(--head);letter-spacing:-.02em;line-height:1.12;margin:0}
h1{font-size:clamp(38px,7vw,74px)}
h2{font-size:clamp(28px,4.4vw,44px);margin:10px 0 14px}
.lead{color:var(--muted);font-size:clamp(16px,2vw,19px);max-width:560px}
.hero{padding-top:clamp(48px,9vw,110px);overflow:hidden}
.hero-grid{display:grid;grid-template-columns:1.1fr .9fr;gap:48px;align-items:center}
.hero .actions{display:flex;gap:12px;flex-wrap:wrap;margin-top:28px}
.hero-art{aspect-ratio:1/1.05;border-radius:34px;position:relative;background:radial-gradient(120% 90% at 20% 10%,color-mix(in srgb,var(--accent) 55%,#fff),transparent 60%),linear-gradient(160deg,var(--accent),color-mix(in srgb,var(--accent) 40%,#000));box-shadow:0 40px 80px -40px var(--accent);overflow:hidden}
.hero-art::before,.hero-art::after{content:"";position:absolute;border-radius:50%;border:1.5px solid rgba(255,255,255,.35)}
.hero-art::before{width:62%;aspect-ratio:1;left:19%;top:16%}
.hero-art::after{width:38%;aspect-ratio:1;left:31%;top:28%;background:rgba(255,255,255,.12)}
@media (max-width:860px){.hero-grid{grid-template-columns:1fr}.hero-art{aspect-ratio:16/10}}
.stats{display:flex;gap:34px;flex-wrap:wrap;margin-top:38px}
.stats b{display:block;font:700 28px var(--head)}
.stats span{color:var(--muted);font-size:14px}
.cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:18px;margin-top:34px}
.card{background:var(--surface);border:1px solid var(--line);border-radius:var(--radius);padding:26px;transition:transform .25s,box-shadow .25s}
.card:hover{transform:translateY(-4px);box-shadow:0 18px 40px -22px rgba(0,0,0,.4)}
.card h3{font-size:21px;margin-bottom:8px}
.card p{margin:0;color:var(--muted)}
.card .ico{width:44px;height:44px;border-radius:14px;background:color-mix(in srgb,var(--accent) 14%,transparent);color:var(--accent);display:grid;place-items:center;font:700 18px var(--head);margin-bottom:16px}
.alt{background:var(--surface-2)}
.split{display:grid;grid-template-columns:1fr 1fr;gap:48px;align-items:center}
@media (max-width:860px){.split{grid-template-columns:1fr}}
.tabs{display:flex;gap:8px;flex-wrap:wrap;margin:26px 0 8px}
.tab{min-height:40px;padding:0 18px;border-radius:999px;border:1px solid var(--line);background:var(--surface);color:var(--text);font:500 14.5px var(--font);cursor:pointer}
.tab.active{background:var(--text);color:var(--bg);border-color:var(--text)}
.menu-list{display:grid;grid-template-columns:repeat(2,1fr);gap:6px 44px;margin-top:18px}
@media (max-width:760px){.menu-list{grid-template-columns:1fr}}
.dish{display:grid;grid-template-columns:1fr auto;gap:2px 16px;padding:16px 0;border-bottom:1px dashed var(--line)}
.dish h3{font-size:18px;font-family:var(--font);font-weight:600;letter-spacing:0}
.dish .price{font:700 17px var(--head);color:var(--accent)}
.dish p{grid-column:1/-1;margin:0;color:var(--muted);font-size:14.5px}
.dish[hidden]{display:none}
.price-card{text-align:left;display:flex;flex-direction:column;gap:14px}
.price-card.pop{border-color:var(--accent);box-shadow:0 20px 50px -28px var(--accent)}
.price-card .amount{font:700 40px var(--head)}
.price-card ul{list-style:none;padding:0;margin:0;color:var(--muted);display:grid;gap:8px}
.price-card li::before{content:"\\2713";color:var(--accent);font-weight:700;margin-right:10px}
form.form{display:grid;gap:14px;background:var(--surface);border:1px solid var(--line);border-radius:var(--radius);padding:clamp(20px,4vw,34px)}
.row2{display:grid;grid-template-columns:1fr 1fr;gap:14px}
@media (max-width:560px){.row2{grid-template-columns:1fr}}
label{display:grid;gap:6px;font-weight:600;font-size:14px}
input,select,textarea{font:400 16px var(--font);min-height:48px;padding:10px 14px;border-radius:14px;border:1px solid var(--line);background:var(--bg);color:var(--text);width:100%}
textarea{min-height:110px;resize:vertical}
input:focus,select:focus,textarea:focus{outline:2px solid var(--accent);outline-offset:1px}
.form-msg{min-height:22px;font-weight:600;color:var(--accent)}
.faq details{border-bottom:1px solid var(--line);padding:16px 0}
.faq summary{cursor:pointer;font-weight:600;font-size:17px}
.faq p{color:var(--muted);margin:10px 0 0}
.quote{font:italic 400 19px/1.55 var(--head)}
.quote small{display:block;margin-top:14px;font:600 14px var(--font);color:var(--muted);font-style:normal}
footer{padding:36px 0 52px;border-top:1px solid var(--line);color:var(--muted);font-size:14.5px}
.foot{display:flex;justify-content:space-between;gap:16px;flex-wrap:wrap}
.reveal{opacity:0;transform:translateY(18px);transition:opacity .7s,transform .7s}
.reveal.in{opacity:1;transform:none}
@media (prefers-reduced-motion:reduce){*{transition:none!important;animation:none!important}.reveal{opacity:1;transform:none}}
`;

const baseJs = (key) => `// ${key} — interactions (vanilla JavaScript, no dependencies)
(function () {
  'use strict';
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };

  // Mobile navigation
  var burger = $('.burger'), list = $('.nav ul');
  if (burger && list) {
    burger.addEventListener('click', function () {
      var open = list.classList.toggle('open');
      burger.setAttribute('aria-expanded', String(open));
    });
    $$('a', list).forEach(function (a) { a.addEventListener('click', function () { list.classList.remove('open'); }); });
  }

  // Theme toggle (remembered in localStorage)
  var root = document.documentElement, themeBtn = $('#themeBtn');
  try { var saved = localStorage.getItem('${key}-theme'); if (saved) root.setAttribute('data-theme', saved); } catch (e) {}
  if (themeBtn) themeBtn.addEventListener('click', function () {
    var dark = root.getAttribute('data-theme') === 'dark' || (!root.getAttribute('data-theme') && matchMedia('(prefers-color-scheme: dark)').matches);
    var next = dark ? 'light' : 'dark';
    root.setAttribute('data-theme', next);
    try { localStorage.setItem('${key}-theme', next); } catch (e) {}
  });

  // Menu / content filter tabs
  $$('.tab').forEach(function (tab) {
    tab.addEventListener('click', function () {
      $$('.tab').forEach(function (t) { t.classList.toggle('active', t === tab); });
      var cat = tab.getAttribute('data-filter');
      $$('.dish').forEach(function (d) { d.hidden = cat !== 'all' && d.getAttribute('data-cat') !== cat; });
    });
  });

  // Reveal on scroll
  var items = $$('.reveal');
  if ('IntersectionObserver' in window) {
    var io = new IntersectionObserver(function (es) {
      es.forEach(function (e) { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } });
    }, { threshold: 0.12 });
    items.forEach(function (el) { io.observe(el); });
  } else { items.forEach(function (el) { el.classList.add('in'); }); }

  // Forms (demo: stored locally, nothing is sent anywhere)
  $$('form.form').forEach(function (form) {
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var msg = $('.form-msg', form), data = {};
      $$('input,select,textarea', form).forEach(function (f) { if (f.name) data[f.name] = f.value; });
      if (!form.checkValidity()) { msg.textContent = form.getAttribute('data-error') || 'Please check the fields.'; return; }
      try { var all = JSON.parse(localStorage.getItem('${key}-requests') || '[]'); all.push(Object.assign({ at: new Date().toISOString() }, data)); localStorage.setItem('${key}-requests', JSON.stringify(all)); } catch (err) {}
      msg.textContent = form.getAttribute('data-ok') || 'Thank you!';
      form.reset();
    });
  });
})();
`;

const T = {
  ua: {
    nav: ['Про нас', 'Меню', 'Бронювання', 'Контакти'], theme: 'Змінити тему', lang: 'uk',
    rest: {
      eyebrow: 'Сезонна кухня · відкрито щодня', h1: 'Смак, який варто <em>відчути</em>', lead: 'Авторська кухня з локальних продуктів, затишна атмосфера та уважний сервіс — у серці міста.',
      cta1: 'Забронювати стіл', cta2: 'Переглянути меню', stats: [['12', 'років досвіду'], ['40+', 'страв у меню'], ['4.9', 'рейтинг гостей']],
      aboutE: 'Про нас', aboutH: 'Готуємо повільно, подаємо з любов\'ю', aboutP: 'Ми працюємо з фермерами поруч і змінюємо меню разом із сезонами. Відкрита кухня, жива музика по п\'ятницях і келих вина, підібраний саме до вашої страви.',
      cards: [['01', 'Локальні продукти', 'Овочі, сир і м\'ясо — від перевірених фермерів регіону.'], ['02', 'Авторські рецепти', 'Шеф-кухар поєднує класику з сучасними техніками.'], ['03', 'Винна карта', 'Понад 60 позицій, від домашніх вин до рідкісних шампанських.']],
      menuE: 'Меню', menuH: 'Наші страви', tabs: [['all', 'Усе'], ['starters', 'Закуски'], ['mains', 'Основні'], ['desserts', 'Десерти']],
      dishes: [['starters', 'Тартар із лосося', 'Авокадо, цитрусова заправка, хрусткі чіпси з жита', '240'], ['starters', 'Крем-суп із гарбуза', 'Імбир, кокосові вершки, насіння гарбуза', '170'], ['starters', 'Бурата з томатами', 'Печені томати, базилік, оливкова олія', '260'], ['mains', 'Стейк рибай', 'Соус перець, печені овочі, картопля конфі', '720'], ['mains', 'Різото з білими грибами', 'Пармезан, трюфельне масло', '340'], ['mains', 'Філе дорадо', 'Лимонний буро-блан, спаржа', '460'], ['desserts', 'Тірамісу', 'Маскарпоне, еспресо, какао', '190'], ['desserts', 'Фондан', 'Гарячий шоколад, ванільне морозиво', '210']],
      resE: 'Бронювання', resH: 'Забронюйте стіл', resP: 'Заповніть форму — ми підтвердимо бронь протягом години.',
      f: { name: 'Ім\'я', phone: 'Телефон', date: 'Дата', time: 'Час', guests: 'Гостей', note: 'Побажання', send: 'Надіслати запит', ok: 'Дякуємо! Ми зв\'яжемося з вами найближчим часом.', err: 'Перевірте, будь ласка, поля форми.' },
      foot: ['вул. Прикладна, 12', 'Щодня 12:00 — 23:00']
    },
    land: {
      nav: ['Можливості', 'Ціни', 'Питання', 'Контакти'], eyebrow: 'Новий продукт', h1: 'Робіть більше. <em>Простіше.</em>', lead: 'Сучасний сервіс, який економить ваш час: швидкий старт, продуманий дизайн і чесні ціни.',
      cta1: 'Спробувати безкоштовно', cta2: 'Дізнатися більше', stats: [['10k+', 'користувачів'], ['99.9%', 'аптайм'], ['4.8', 'середня оцінка']],
      fE: 'Можливості', fH: 'Усе потрібне — в одному місці', cards: [['A', 'Швидкий старт', 'Налаштування за хвилини, без складних інструкцій.'], ['B', 'Безпека', 'Ваші дані захищені, а доступи — під вашим контролем.'], ['C', 'Аналітика', 'Наочні звіти допомагають приймати рішення.']],
      pE: 'Ціни', pH: 'Оберіть свій план', plans: [['Старт', '0 ₴', ['1 проєкт', 'Базова аналітика', 'Спільнота'], false], ['Про', '490 ₴', ['10 проєктів', 'Розширена аналітика', 'Пріоритетна підтримка'], true], ['Команда', '1 490 ₴', ['Без обмежень', 'Ролі та доступи', 'Персональний менеджер'], false]], per: '/ міс',
      qE: 'Питання', qH: 'Часті запитання', faq: [['Чи потрібна картка для старту?', 'Ні, безкоштовний план доступний без картки.'], ['Чи можна змінити план пізніше?', 'Так, у будь-який момент — перерахунок відбувається автоматично.'], ['Де зберігаються дані?', 'У захищених дата-центрах ЄС із щоденним резервним копіюванням.']],
      cE: 'Контакти', cH: 'Напишіть нам', f: { name: 'Ім\'я', email: 'Email', msg: 'Повідомлення', send: 'Надіслати', ok: 'Дякуємо! Відповімо найближчим часом.', err: 'Перевірте, будь ласка, поля форми.' }
    },
    port: {
      nav: ['Роботи', 'Про мене', 'Контакти'], eyebrow: 'Дизайнер і розробник', h1: 'Створюю <em>цифрові</em> продукти', lead: 'Допомагаю командам перетворювати ідеї на зручні та красиві інтерфейси.',
      cta1: 'Мої роботи', cta2: 'Написати мені', stats: [['40+', 'проєктів'], ['8', 'років досвіду'], ['15', 'країн клієнтів']],
      wE: 'Роботи', wH: 'Обрані проєкти', cards: [['01', 'Фінтех-застосунок', 'Дизайн-система та мобільний клієнт.'], ['02', 'Інтернет-магазин', 'Редизайн і зростання конверсії на 32%.'], ['03', 'Платформа навчання', 'Продуктовий дизайн від ідеї до запуску.']],
      aE: 'Про мене', aH: 'Дизайн, що працює', aP: 'Я поєдную візуальну чистоту з продуманою логікою. Люблю прототипувати швидко та тестувати з реальними користувачами.',
      cE: 'Контакти', cH: 'Давайте працювати разом', f: { name: 'Ім\'я', email: 'Email', msg: 'Повідомлення', send: 'Надіслати', ok: 'Дякую! Відповім найближчим часом.', err: 'Перевірте, будь ласка, поля форми.' }
    }
  },
  en: {
    nav: ['About', 'Menu', 'Reservations', 'Contact'], theme: 'Toggle theme', lang: 'en',
    rest: {
      eyebrow: 'Seasonal kitchen · open daily', h1: 'Flavour worth <em>savouring</em>', lead: 'Chef-driven cooking from local produce, a calm room and attentive service — in the heart of the city.',
      cta1: 'Book a table', cta2: 'See the menu', stats: [['12', 'years of craft'], ['40+', 'dishes'], ['4.9', 'guest rating']],
      aboutE: 'About', aboutH: 'Cooked slowly, served with care', aboutP: 'We work with nearby farms and change the menu with the seasons. Open kitchen, live music on Fridays and a glass of wine chosen for your plate.',
      cards: [['01', 'Local produce', 'Vegetables, cheese and meat from trusted regional farms.'], ['02', 'Signature recipes', 'Our chef pairs classics with modern technique.'], ['03', 'Wine list', 'Over 60 bottles, from house pours to rare champagne.']],
      menuE: 'Menu', menuH: 'Our dishes', tabs: [['all', 'All'], ['starters', 'Starters'], ['mains', 'Mains'], ['desserts', 'Desserts']],
      dishes: [['starters', 'Salmon tartare', 'Avocado, citrus dressing, crisp rye', '14'], ['starters', 'Pumpkin velouté', 'Ginger, coconut cream, toasted seeds', '9'], ['starters', 'Burrata & tomatoes', 'Roasted tomatoes, basil, olive oil', '13'], ['mains', 'Ribeye steak', 'Pepper sauce, roasted vegetables, confit potato', '38'], ['mains', 'Porcini risotto', 'Parmesan, truffle butter', '19'], ['mains', 'Sea bream fillet', 'Lemon beurre blanc, asparagus', '27'], ['desserts', 'Tiramisu', 'Mascarpone, espresso, cocoa', '9'], ['desserts', 'Chocolate fondant', 'Warm chocolate, vanilla ice cream', '11']],
      resE: 'Reservations', resH: 'Book a table', resP: 'Fill in the form and we will confirm within an hour.',
      f: { name: 'Name', phone: 'Phone', date: 'Date', time: 'Time', guests: 'Guests', note: 'Notes', send: 'Send request', ok: 'Thank you! We will get back to you shortly.', err: 'Please check the form fields.' },
      foot: ['12 Example Street', 'Daily 12:00 — 23:00']
    },
    land: {
      nav: ['Features', 'Pricing', 'FAQ', 'Contact'], eyebrow: 'New product', h1: 'Do more. <em>Simply.</em>', lead: 'A modern service that saves your time: instant setup, thoughtful design and honest pricing.',
      cta1: 'Try for free', cta2: 'Learn more', stats: [['10k+', 'users'], ['99.9%', 'uptime'], ['4.8', 'average rating']],
      fE: 'Features', fH: 'Everything in one place', cards: [['A', 'Fast start', 'Set up in minutes with no complicated manuals.'], ['B', 'Security', 'Your data is protected and access stays under your control.'], ['C', 'Analytics', 'Clear reports that make decisions easier.']],
      pE: 'Pricing', pH: 'Pick your plan', plans: [['Start', '$0', ['1 project', 'Basic analytics', 'Community'], false], ['Pro', '$12', ['10 projects', 'Advanced analytics', 'Priority support'], true], ['Team', '$39', ['Unlimited', 'Roles & permissions', 'Account manager'], false]], per: '/ mo',
      qE: 'FAQ', qH: 'Common questions', faq: [['Do I need a card to start?', 'No, the free plan needs no card.'], ['Can I change plans later?', 'Yes, any time — billing adjusts automatically.'], ['Where is data stored?', 'In secure EU data centres with daily backups.']],
      cE: 'Contact', cH: 'Get in touch', f: { name: 'Name', email: 'Email', msg: 'Message', send: 'Send', ok: 'Thank you! We will reply soon.', err: 'Please check the form fields.' }
    },
    port: {
      nav: ['Work', 'About', 'Contact'], eyebrow: 'Designer & developer', h1: 'I build <em>digital</em> products', lead: 'I help teams turn ideas into interfaces that feel effortless and look sharp.',
      cta1: 'View work', cta2: 'Say hello', stats: [['40+', 'projects'], ['8', 'years'], ['15', 'countries']],
      wE: 'Work', wH: 'Selected projects', cards: [['01', 'Fintech app', 'Design system and mobile client.'], ['02', 'Online store', 'Redesign that lifted conversion by 32%.'], ['03', 'Learning platform', 'Product design from idea to launch.']],
      aE: 'About', aH: 'Design that works', aP: 'I combine visual clarity with thoughtful logic. I like prototyping fast and testing with real users.',
      cE: 'Contact', cH: 'Let\'s work together', f: { name: 'Name', email: 'Email', msg: 'Message', send: 'Send', ok: 'Thank you! I will reply soon.', err: 'Please check the form fields.' }
    }
  }
};

const header = (brand, links, L) => `<header class="site-header">
    <div class="wrap nav">
      <a class="brand" href="#top">${brand}</a>
      <ul>
${links.map(([id, t]) => `        <li><a href="#${id}">${esc(t)}</a></li>`).join('\n')}
      </ul>
      <button class="icon-btn" id="themeBtn" type="button" aria-label="${esc(L.theme)}">&#9680;</button>
      <button class="icon-btn burger" type="button" aria-label="Menu" aria-expanded="false">&#9776;</button>
    </div>
  </header>`;
const doc = (title, L, body, key, desc) => `<!DOCTYPE html>
<html lang="${L.lang}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${esc(title)}</title>
  <meta name="description" content="${esc(desc || title)}">
  <link rel="stylesheet" href="style.css">
</head>
<body id="top">
  ${body}
  <script src="script.js" defer></script>
</body>
</html>
`;
const em = h => h; // headings already contain <em> markup from the dictionary
const stats = s => `<div class="stats">${s.map(([b, t]) => `<div><b>${esc(b)}</b><span>${esc(t)}</span></div>`).join('')}</div>`;
const cards = c => `<div class="cards">${c.map(([i, t, p]) => `
        <article class="card reveal"><div class="ico">${esc(i)}</div><h3>${esc(t)}</h3><p>${esc(p)}</p></article>`).join('')}
      </div>`;
const footer = (brand, a, b) => `<footer><div class="wrap foot"><span>&copy; ${new Date().getFullYear()} ${brand}</span><span>${esc(a)}</span><span>${esc(b)}</span></div></footer>`;
const field = (lbl, name, type = 'text', extra = '') => `<label>${esc(lbl)}<input name="${name}" type="${type}" ${extra} required></label>`;

function tRestaurant(t, lang, accent, brand) {
  const L = T[lang], R = L.rest, f = R.f;
  const body = `${header(esc(brand).replace(/(\S+)$/, '<span>$1</span>'), [['about', L.nav[0]], ['menu', L.nav[1]], ['reserve', L.nav[2]], ['contact', L.nav[3]]], L)}
  <main>
    <section class="hero"><div class="wrap hero-grid">
      <div class="reveal"><p class="eyebrow">${esc(R.eyebrow)}</p><h1>${R.h1}</h1><p class="lead">${esc(R.lead)}</p>
        <div class="actions"><a class="btn" href="#reserve">${esc(R.cta1)}</a><a class="btn ghost" href="#menu">${esc(R.cta2)}</a></div>${stats(R.stats)}</div>
      <div class="hero-art reveal" role="img" aria-label="${esc(brand)}"></div>
    </div></section>
    <section id="about" class="alt"><div class="wrap">
      <p class="eyebrow">${esc(R.aboutE)}</p><h2>${esc(R.aboutH)}</h2><p class="lead">${esc(R.aboutP)}</p>${cards(R.cards)}
    </div></section>
    <section id="menu"><div class="wrap">
      <p class="eyebrow">${esc(R.menuE)}</p><h2>${esc(R.menuH)}</h2>
      <div class="tabs" role="tablist">${R.tabs.map(([k, n], i) => `<button class="tab${i ? '' : ' active'}" type="button" data-filter="${k}">${esc(n)}</button>`).join('')}</div>
      <div class="menu-list">${R.dishes.map(([c, n, d, p]) => `
        <div class="dish" data-cat="${c}"><h3>${esc(n)}</h3><span class="price">${lang === 'ua' ? p + ' ₴' : '$' + p}</span><p>${esc(d)}</p></div>`).join('')}
      </div>
    </div></section>
    <section id="reserve" class="alt"><div class="wrap split">
      <div><p class="eyebrow">${esc(R.resE)}</p><h2>${esc(R.resH)}</h2><p class="lead">${esc(R.resP)}</p></div>
      <form class="form" novalidate data-ok="${esc(f.ok)}" data-error="${esc(f.err)}">
        <div class="row2">${field(f.name, 'name', 'text', 'autocomplete="name"')}${field(f.phone, 'phone', 'tel', 'autocomplete="tel"')}</div>
        <div class="row2">${field(f.date, 'date', 'date')}${field(f.time, 'time', 'time')}</div>
        <label>${esc(f.guests)}<select name="guests">${[1, 2, 3, 4, 5, 6, 8, 10].map(n => `<option>${n}</option>`).join('')}</select></label>
        <label>${esc(f.note)}<textarea name="note"></textarea></label>
        <button class="btn" type="submit">${esc(f.send)}</button><p class="form-msg" role="status"></p>
      </form>
    </div></section>
  </main>
  <span id="contact"></span>
  ${footer(esc(brand), R.foot[0], R.foot[1])}`;
  return [{ name: 'index.html', content: doc(brand, L, body, 'rest', R.lead) }, { name: 'style.css', content: baseCss(accent, true) }, { name: 'script.js', content: baseJs('restaurant') }];
}
function tLanding(t, lang, accent, brand) {
  const L = T[lang], R = L.land, f = R.f;
  const body = `${header(esc(brand).replace(/(\S+)$/, '<span>$1</span>'), [['features', R.nav[0]], ['pricing', R.nav[1]], ['faq', R.nav[2]], ['contact', R.nav[3]]], L)}
  <main>
    <section class="hero"><div class="wrap hero-grid">
      <div class="reveal"><p class="eyebrow">${esc(R.eyebrow)}</p><h1>${R.h1}</h1><p class="lead">${esc(R.lead)}</p>
        <div class="actions"><a class="btn" href="#contact">${esc(R.cta1)}</a><a class="btn ghost" href="#features">${esc(R.cta2)}</a></div>${stats(R.stats)}</div>
      <div class="hero-art reveal" role="img" aria-label="${esc(brand)}"></div>
    </div></section>
    <section id="features" class="alt"><div class="wrap"><p class="eyebrow">${esc(R.fE)}</p><h2>${esc(R.fH)}</h2>${cards(R.cards)}</div></section>
    <section id="pricing"><div class="wrap"><p class="eyebrow">${esc(R.pE)}</p><h2>${esc(R.pH)}</h2>
      <div class="cards">${R.plans.map(([n, p, li, pop]) => `
        <article class="card price-card reveal${pop ? ' pop' : ''}"><h3>${esc(n)}</h3><div class="amount">${esc(p)}<small style="font:500 14px var(--font);color:var(--muted)"> ${esc(R.per)}</small></div><ul>${li.map(x => `<li>${esc(x)}</li>`).join('')}</ul><a class="btn${pop ? '' : ' ghost'}" href="#contact">${esc(R.cta1)}</a></article>`).join('')}
      </div></div></section>
    <section id="faq" class="alt"><div class="wrap faq"><p class="eyebrow">${esc(R.qE)}</p><h2>${esc(R.qH)}</h2>${R.faq.map(([q, a]) => `<details><summary>${esc(q)}</summary><p>${esc(a)}</p></details>`).join('')}</div></section>
    <section id="contact"><div class="wrap split"><div><p class="eyebrow">${esc(R.cE)}</p><h2>${esc(R.cH)}</h2></div>
      <form class="form" novalidate data-ok="${esc(f.ok)}" data-error="${esc(f.err)}">${field(f.name, 'name')}${field(f.email, 'email', 'email')}<label>${esc(f.msg)}<textarea name="message" required></textarea></label><button class="btn" type="submit">${esc(f.send)}</button><p class="form-msg" role="status"></p></form></div></section>
  </main>
  ${footer(esc(brand), '', '')}`;
  return [{ name: 'index.html', content: doc(brand, L, body, 'land', R.lead) }, { name: 'style.css', content: baseCss(accent, false) }, { name: 'script.js', content: baseJs('landing') }];
}
function tPortfolio(t, lang, accent, brand) {
  const L = T[lang], R = L.port, f = R.f;
  const body = `${header(esc(brand).replace(/(\S+)$/, '<span>$1</span>'), [['work', R.nav[0]], ['about', R.nav[1]], ['contact', R.nav[2]]], L)}
  <main>
    <section class="hero"><div class="wrap hero-grid">
      <div class="reveal"><p class="eyebrow">${esc(R.eyebrow)}</p><h1>${R.h1}</h1><p class="lead">${esc(R.lead)}</p>
        <div class="actions"><a class="btn" href="#work">${esc(R.cta1)}</a><a class="btn ghost" href="#contact">${esc(R.cta2)}</a></div>${stats(R.stats)}</div>
      <div class="hero-art reveal" role="img" aria-label="${esc(brand)}"></div>
    </div></section>
    <section id="work" class="alt"><div class="wrap"><p class="eyebrow">${esc(R.wE)}</p><h2>${esc(R.wH)}</h2>${cards(R.cards)}</div></section>
    <section id="about"><div class="wrap"><p class="eyebrow">${esc(R.aE)}</p><h2>${esc(R.aH)}</h2><p class="lead">${esc(R.aP)}</p></div></section>
    <section id="contact" class="alt"><div class="wrap split"><div><p class="eyebrow">${esc(R.cE)}</p><h2>${esc(R.cH)}</h2></div>
      <form class="form" novalidate data-ok="${esc(f.ok)}" data-error="${esc(f.err)}">${field(f.name, 'name')}${field(f.email, 'email', 'email')}<label>${esc(f.msg)}<textarea name="message" required></textarea></label><button class="btn" type="submit">${esc(f.send)}</button><p class="form-msg" role="status"></p></form></div></section>
  </main>
  ${footer(esc(brand), '', '')}`;
  return [{ name: 'index.html', content: doc(brand, L, body, 'port', R.lead) }, { name: 'style.css', content: baseCss(accent, false) }, { name: 'script.js', content: baseJs('portfolio') }];
}

const appCss = accent => `:root{--accent:${accent};--bg:#f6f6f4;--surface:#fff;--text:#111;--muted:#6b6b68;--line:rgba(0,0,0,.1)}
@media (prefers-color-scheme:dark){:root{--bg:#0e0e0e;--surface:#191919;--text:#f2f2f0;--muted:#a0a09b;--line:rgba(255,255,255,.12)}}
*{box-sizing:border-box}
body{margin:0;min-height:100vh;display:grid;place-items:center;padding:20px;font:16px/1.5 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;background:var(--bg);color:var(--text)}
.app{width:min(460px,100%);background:var(--surface);border:1px solid var(--line);border-radius:28px;padding:24px;box-shadow:0 30px 70px -40px rgba(0,0,0,.45)}
h1{margin:0 0 4px;font-size:26px;letter-spacing:-.02em}
.sub{margin:0 0 18px;color:var(--muted)}
button{font:inherit;cursor:pointer}
.btn{min-height:46px;padding:0 20px;border-radius:14px;border:0;background:var(--accent);color:#fff;font-weight:600}
input[type=text]{flex:1;min-height:46px;padding:0 14px;border-radius:14px;border:1px solid var(--line);background:var(--bg);color:var(--text);font:inherit;min-width:0}
input:focus{outline:2px solid var(--accent)}
`;
function tTodo(lang, accent, title) {
  const ua = lang === 'ua';
  const S = ua ? { sub: 'Плануйте день без зайвого шуму', ph: 'Нова задача…', add: 'Додати', all: 'Усі', act: 'Активні', done: 'Виконані', left: 'залишилось', clear: 'Очистити виконані', empty: 'Поки що порожньо' } : { sub: 'Plan your day without the noise', ph: 'New task…', add: 'Add', all: 'All', act: 'Active', done: 'Done', left: 'left', clear: 'Clear completed', empty: 'Nothing here yet' };
  const html = `<!DOCTYPE html>
<html lang="${ua ? 'uk' : 'en'}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${esc(title)}</title>
  <link rel="stylesheet" href="style.css">
</head>
<body>
  <main class="app">
    <h1>${esc(title)}</h1>
    <p class="sub">${S.sub}</p>
    <form id="form" class="add"><input id="text" type="text" placeholder="${S.ph}" autocomplete="off" aria-label="${S.ph}" required><button class="btn" type="submit">${S.add}</button></form>
    <div class="filters" role="group">
      <button class="f active" data-f="all" type="button">${S.all}</button><button class="f" data-f="active" type="button">${S.act}</button><button class="f" data-f="done" type="button">${S.done}</button>
    </div>
    <ul id="list" class="list"></ul>
    <p class="empty" id="empty">${S.empty}</p>
    <div class="foot"><span id="count"></span><button id="clear" type="button" class="link">${S.clear}</button></div>
  </main>
  <script src="script.js"></script>
</body>
</html>
`;
  const css = appCss(accent) + `.add{display:flex;gap:10px;margin-bottom:16px}
.filters{display:flex;gap:6px;margin-bottom:10px}
.f{min-height:36px;padding:0 14px;border-radius:999px;border:1px solid var(--line);background:transparent;color:var(--muted)}
.f.active{background:var(--text);color:var(--bg);border-color:var(--text)}
.list{list-style:none;margin:0;padding:0}
.item{display:flex;align-items:center;gap:12px;padding:12px 4px;border-bottom:1px solid var(--line);animation:pop .25s ease}
.item label{flex:1;display:flex;align-items:center;gap:12px;cursor:pointer;word-break:break-word}
.item input{width:20px;height:20px;accent-color:var(--accent)}
.item.done span{text-decoration:line-through;color:var(--muted)}
.del{width:34px;height:34px;border-radius:50%;border:0;background:transparent;color:var(--muted);font-size:20px}
.del:hover{background:var(--line);color:var(--text)}
.empty{text-align:center;color:var(--muted);margin:22px 0 6px}
.foot{display:flex;justify-content:space-between;align-items:center;margin-top:12px;color:var(--muted);font-size:14px}
.link{background:none;border:0;color:var(--muted);text-decoration:underline}
@keyframes pop{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:none}}
`;
  const js = `// ${title} — to-do list with localStorage persistence
(function () {
  'use strict';
  var KEY = 'glasses-todo';
  var form = document.getElementById('form'), input = document.getElementById('text'), list = document.getElementById('list');
  var empty = document.getElementById('empty'), count = document.getElementById('count'), clearBtn = document.getElementById('clear');
  var filter = 'all', tasks = [];
  try { tasks = JSON.parse(localStorage.getItem(KEY) || '[]'); } catch (e) { tasks = []; }

  function save() { try { localStorage.setItem(KEY, JSON.stringify(tasks)); } catch (e) {} }
  function render() {
    list.textContent = '';
    var shown = tasks.filter(function (t) { return filter === 'all' || (filter === 'done' ? t.done : !t.done); });
    shown.forEach(function (t) {
      var li = document.createElement('li'); li.className = 'item' + (t.done ? ' done' : '');
      var label = document.createElement('label'), cb = document.createElement('input'), sp = document.createElement('span');
      cb.type = 'checkbox'; cb.checked = t.done; sp.textContent = t.text;
      cb.addEventListener('change', function () { t.done = cb.checked; save(); render(); });
      label.append(cb, sp);
      var del = document.createElement('button'); del.className = 'del'; del.type = 'button'; del.setAttribute('aria-label', 'Delete'); del.textContent = '\\u00d7';
      del.addEventListener('click', function () { tasks = tasks.filter(function (x) { return x !== t; }); save(); render(); });
      li.append(label, del); list.append(li);
    });
    empty.hidden = shown.length > 0;
    var left = tasks.filter(function (t) { return !t.done; }).length;
    count.textContent = left + ' ${S.left}';
    clearBtn.hidden = !tasks.some(function (t) { return t.done; });
  }
  form.addEventListener('submit', function (e) {
    e.preventDefault();
    var v = input.value.trim(); if (!v) return;
    tasks.unshift({ text: v, done: false }); input.value = ''; save(); render();
  });
  Array.prototype.forEach.call(document.querySelectorAll('.f'), function (b) {
    b.addEventListener('click', function () {
      filter = b.getAttribute('data-f');
      Array.prototype.forEach.call(document.querySelectorAll('.f'), function (x) { x.classList.toggle('active', x === b); });
      render();
    });
  });
  clearBtn.addEventListener('click', function () { tasks = tasks.filter(function (t) { return !t.done; }); save(); render(); });
  render();
})();
`;
  return [{ name: 'index.html', content: html }, { name: 'style.css', content: css }, { name: 'script.js', content: js }];
}
function tCalc(lang, accent, title) {
  const html = `<!DOCTYPE html>
<html lang="${lang === 'ua' ? 'uk' : 'en'}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${esc(title)}</title>
  <link rel="stylesheet" href="style.css">
</head>
<body>
  <main class="app calc">
    <div class="screen"><div id="expr" class="expr"></div><div id="out" class="out" aria-live="polite">0</div></div>
    <div class="keys" id="keys">
      <button data-k="C" class="fn">C</button><button data-k="B" class="fn" aria-label="Backspace">&#9003;</button><button data-k="%" class="fn">%</button><button data-k="/" class="op">&divide;</button>
      <button data-k="7">7</button><button data-k="8">8</button><button data-k="9">9</button><button data-k="*" class="op">&times;</button>
      <button data-k="4">4</button><button data-k="5">5</button><button data-k="6">6</button><button data-k="-" class="op">&minus;</button>
      <button data-k="1">1</button><button data-k="2">2</button><button data-k="3">3</button><button data-k="+" class="op">+</button>
      <button data-k="0" class="wide">0</button><button data-k=".">.</button><button data-k="=" class="eq">=</button>
    </div>
  </main>
  <script src="script.js"></script>
</body>
</html>
`;
  const css = appCss(accent) + `.calc{padding:18px}
.screen{padding:18px 8px 14px;text-align:right;min-height:112px;display:flex;flex-direction:column;justify-content:flex-end}
.expr{color:var(--muted);min-height:24px;font-size:18px;word-break:break-all}
.out{font-size:52px;font-weight:600;letter-spacing:-.03em;word-break:break-all;line-height:1.1}
.keys{display:grid;grid-template-columns:repeat(4,1fr);gap:10px}
.keys button{min-height:62px;border-radius:18px;border:0;background:var(--bg);color:var(--text);font-size:22px;font-weight:500;transition:transform .1s,filter .15s}
.keys button:active{transform:scale(.94)}
.keys .fn{color:var(--accent)}.keys .op{background:color-mix(in srgb,var(--accent) 16%,var(--bg));color:var(--accent);font-size:26px}
.keys .eq{background:var(--accent);color:#fff}.keys .wide{grid-column:span 2}
`;
  const js = `// Calculator — safe expression parser (no eval)
(function () {
  'use strict';
  var expr = '', out = document.getElementById('out'), exprEl = document.getElementById('expr');

  // Recursive-descent parser: + - * / % and parentheses
  function evaluate(src) {
    var s = src.replace(/\\s+/g, ''), i = 0;
    function peek() { return s[i]; }
    function parseExpr() { var v = parseTerm(); while (peek() === '+' || peek() === '-') { var o = s[i++], r = parseTerm(); v = o === '+' ? v + r : v - r; } return v; }
    function parseTerm() { var v = parseUnary(); while (peek() === '*' || peek() === '/') { var o = s[i++], r = parseUnary(); v = o === '*' ? v * r : v / r; } return v; }
    function parseUnary() { if (peek() === '-') { i++; return -parseUnary(); } return parsePrimary(); }
    function parsePrimary() {
      var v;
      if (peek() === '(') { i++; v = parseExpr(); if (peek() !== ')') throw new Error('paren'); i++; }
      else { var m = /^\\d*\\.?\\d+/.exec(s.slice(i)); if (!m) throw new Error('num'); i += m[0].length; v = parseFloat(m[0]); }
      while (peek() === '%') { i++; v /= 100; }
      return v;
    }
    var res = parseExpr(); if (i !== s.length) throw new Error('syntax'); return res;
  }
  function show() {
    exprEl.textContent = expr.replace(/\\*/g, '\\u00d7').replace(/\\//g, '\\u00f7');
  }
  function press(k) {
    if (k === 'C') { expr = ''; out.textContent = '0'; }
    else if (k === 'B') { expr = expr.slice(0, -1); }
    else if (k === '=') {
      try { var r = evaluate(expr); if (!isFinite(r)) throw new Error('inf'); out.textContent = String(+r.toFixed(10)); expr = String(+r.toFixed(10)); }
      catch (e) { out.textContent = 'Error'; expr = ''; }
    } else { expr += k; try { out.textContent = String(+evaluate(expr).toFixed(10)); } catch (e) { /* incomplete input */ } }
    show();
  }
  document.getElementById('keys').addEventListener('click', function (e) { var b = e.target.closest('button'); if (b) press(b.getAttribute('data-k')); });
  document.addEventListener('keydown', function (e) {
    if (/^[0-9.+\\-*\\/%()]$/.test(e.key)) press(e.key);
    else if (e.key === 'Enter' || e.key === '=') press('=');
    else if (e.key === 'Backspace') press('B');
    else if (e.key === 'Escape') press('C');
  });
})();
`;
  return [{ name: 'index.html', content: html }, { name: 'style.css', content: css }, { name: 'script.js', content: js }];
}
function tSnake(lang, accent, title) {
  const ua = lang === 'ua';
  const html = `<!DOCTYPE html>
<html lang="${ua ? 'uk' : 'en'}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1, user-scalable=no">
  <title>${esc(title)}</title>
  <link rel="stylesheet" href="style.css">
</head>
<body>
  <main class="app">
    <div class="hud"><h1>${esc(title)}</h1><div><span>${ua ? 'Рахунок' : 'Score'}: <b id="score">0</b></span> <span>${ua ? 'Рекорд' : 'Best'}: <b id="best">0</b></span></div></div>
    <div class="stage"><canvas id="game" width="400" height="400" aria-label="Snake game"></canvas>
      <div id="overlay" class="overlay"><p id="msg">${ua ? 'Стрілки / WASD / свайп' : 'Arrows / WASD / swipe'}</p><button id="start" class="btn" type="button">${ua ? 'Грати' : 'Play'}</button></div></div>
  </main>
  <script src="game.js"></script>
</body>
</html>
`;
  const css = appCss(accent) + `.hud{display:flex;justify-content:space-between;align-items:baseline;margin-bottom:14px;gap:12px}
.hud h1{font-size:22px;margin:0}.hud span{margin-left:10px;color:var(--muted);font-size:14px}.hud b{color:var(--text)}
.stage{position:relative;line-height:0}
canvas{width:100%;height:auto;aspect-ratio:1;border-radius:18px;background:var(--bg);border:1px solid var(--line);touch-action:none}
.overlay{position:absolute;inset:0;display:grid;place-content:center;gap:14px;justify-items:center;border-radius:18px;background:color-mix(in srgb,var(--surface) 80%,transparent);backdrop-filter:blur(6px);line-height:1.4;text-align:center}
.overlay.hide{display:none}.overlay p{margin:0;font-weight:600}
`;
  const js = `// Snake — canvas game with keyboard and swipe controls
(function () {
  'use strict';
  var N = 20, cv = document.getElementById('game'), ctx = cv.getContext('2d'), cell = cv.width / N;
  var overlay = document.getElementById('overlay'), msg = document.getElementById('msg'), startBtn = document.getElementById('start');
  var scoreEl = document.getElementById('score'), bestEl = document.getElementById('best');
  var snake, dir, next, food, score, timer, best = +(localStorage.getItem('snake-best') || 0);
  bestEl.textContent = best;

  function css(name) { return getComputedStyle(document.documentElement).getPropertyValue(name).trim(); }
  function place() { do { food = { x: Math.floor(Math.random() * N), y: Math.floor(Math.random() * N) }; } while (snake.some(function (s) { return s.x === food.x && s.y === food.y; })); }
  function reset() { snake = [{ x: 10, y: 10 }, { x: 9, y: 10 }, { x: 8, y: 10 }]; dir = next = { x: 1, y: 0 }; score = 0; scoreEl.textContent = 0; place(); }
  function step() {
    dir = next;
    var head = { x: snake[0].x + dir.x, y: snake[0].y + dir.y };
    if (head.x < 0 || head.y < 0 || head.x >= N || head.y >= N || snake.some(function (s) { return s.x === head.x && s.y === head.y; })) return over();
    snake.unshift(head);
    if (head.x === food.x && head.y === food.y) { score++; scoreEl.textContent = score; place(); clearInterval(timer); timer = setInterval(step, Math.max(60, 130 - score * 3)); }
    else snake.pop();
    draw();
  }
  function over() {
    clearInterval(timer);
    if (score > best) { best = score; bestEl.textContent = best; try { localStorage.setItem('snake-best', best); } catch (e) {} }
    msg.textContent = '${ua ? 'Гру завершено. Рахунок' : 'Game over. Score'}: ' + score; startBtn.textContent = '${ua ? 'Ще раз' : 'Again'}'; overlay.classList.remove('hide');
  }
  function rect(x, y, color, r) { ctx.fillStyle = color; ctx.beginPath(); ctx.roundRect(x * cell + 1.5, y * cell + 1.5, cell - 3, cell - 3, r); ctx.fill(); }
  function draw() {
    ctx.clearRect(0, 0, cv.width, cv.height);
    var accent = css('--accent'); rect(food.x, food.y, accent, cell / 2);
    snake.forEach(function (s, i) { ctx.globalAlpha = Math.max(.35, 1 - i / (snake.length + 6)); rect(s.x, s.y, css('--text'), 6); }); ctx.globalAlpha = 1;
  }
  function start() { reset(); overlay.classList.add('hide'); draw(); clearInterval(timer); timer = setInterval(step, 130); }
  function turn(x, y) { if (x === -dir.x && y === -dir.y) return; next = { x: x, y: y }; }
  document.addEventListener('keydown', function (e) {
    var k = e.key.toLowerCase();
    if (k === 'arrowup' || k === 'w') turn(0, -1); else if (k === 'arrowdown' || k === 's') turn(0, 1);
    else if (k === 'arrowleft' || k === 'a') turn(-1, 0); else if (k === 'arrowright' || k === 'd') turn(1, 0); else return;
    e.preventDefault();
  });
  var t0;
  cv.addEventListener('touchstart', function (e) { t0 = e.touches[0]; }, { passive: true });
  cv.addEventListener('touchend', function (e) {
    if (!t0) return; var t = e.changedTouches[0], dx = t.clientX - t0.clientX, dy = t.clientY - t0.clientY;
    if (Math.max(Math.abs(dx), Math.abs(dy)) < 24) return;
    if (Math.abs(dx) > Math.abs(dy)) turn(dx > 0 ? 1 : -1, 0); else turn(0, dy > 0 ? 1 : -1);
  }, { passive: true });
  startBtn.addEventListener('click', start);
  reset(); draw();
})();
`;
  return [{ name: 'index.html', content: html }, { name: 'style.css', content: css }, { name: 'game.js', content: js }];
}
function tTelegram(lang, accent, title) {
  const ua = lang === 'ua';
  const html = `<!DOCTYPE html>
<html lang="${ua ? 'uk' : 'en'}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover">
  <title>${esc(title)}</title>
  <script src="https://telegram.org/js/telegram-web-app.js"></script>
  <link rel="stylesheet" href="style.css">
</head>
<body>
  <main class="app">
    <h1>${esc(title)}</h1>
    <p class="sub" id="who">${ua ? 'Привіт! Це Telegram Mini App.' : 'Hello! This is a Telegram Mini App.'}</p>
    <div class="counter"><button id="minus" class="round" aria-label="-">&minus;</button><b id="n">0</b><button id="plus" class="round" aria-label="+">+</button></div>
    <p class="sub small" id="env"></p>
  </main>
  <script src="app.js"></script>
</body>
</html>
`;
  const css = appCss(accent) + `body{background:var(--tg-theme-bg-color,var(--bg));color:var(--tg-theme-text-color,var(--text))}
.app{background:var(--tg-theme-secondary-bg-color,var(--surface))}
.counter{display:flex;align-items:center;justify-content:center;gap:28px;margin:24px 0}
.counter b{font-size:56px;min-width:90px;text-align:center}
.round{width:60px;height:60px;border-radius:50%;border:0;background:var(--tg-theme-button-color,var(--accent));color:var(--tg-theme-button-text-color,#fff);font-size:28px}
.small{font-size:13px;text-align:center}
`;
  const js = `// Telegram Mini App starter. Works in a normal browser too (the Telegram object is optional).
(function () {
  'use strict';
  var tg = window.Telegram && window.Telegram.WebApp;
  var n = 0, nEl = document.getElementById('n'), env = document.getElementById('env'), who = document.getElementById('who');

  if (tg) {
    tg.ready(); tg.expand();
    var u = tg.initDataUnsafe && tg.initDataUnsafe.user;
    if (u) who.textContent = '${ua ? 'Привіт' : 'Hello'}, ' + (u.first_name || 'friend') + '!';
    env.textContent = 'Telegram WebApp ' + tg.version + ' · ' + tg.platform;
    tg.MainButton.setText('${ua ? 'Надіслати результат' : 'Send result'}');
    tg.MainButton.onClick(function () { tg.sendData(JSON.stringify({ count: n })); });
  } else { env.textContent = '${ua ? 'Відкрито поза Telegram (режим перегляду)' : 'Opened outside Telegram (preview mode)'}'; }

  function set(v) {
    n = v; nEl.textContent = n;
    if (tg) { if (n > 0) tg.MainButton.show(); else tg.MainButton.hide(); if (tg.HapticFeedback) tg.HapticFeedback.impactOccurred('light'); }
  }
  document.getElementById('plus').addEventListener('click', function () { set(n + 1); });
  document.getElementById('minus').addEventListener('click', function () { set(Math.max(0, n - 1)); });
})();
`;
  const readme = `# ${title}\n\nTelegram Mini App starter.\n\n1. Host the folder on any HTTPS static host (GitHub Pages works).\n2. In @BotFather: /newapp (or /setmenubutton) and paste the HTTPS URL.\n3. Use \`Telegram.WebApp.sendData()\` to pass results back to your bot.\n\nNever put bot tokens in frontend code; keep them on your server.\n`;
  return [{ name: 'index.html', content: html }, { name: 'style.css', content: css }, { name: 'app.js', content: js }, { name: 'README.md', content: readme }];
}
function tPython(t, lang, title) {
  const ua = lang === 'ua';
  if (/бот|bot/i.test(t)) {
    return [{ name: 'bot.py', content: `"""Telegram bot skeleton (python-telegram-bot v21+).

Install:  pip install python-telegram-bot
Run:      BOT_TOKEN=123:ABC python bot.py
Never hard-code the token in the source.
"""
import logging
import os

from telegram import Update
from telegram.ext import Application, CommandHandler, ContextTypes, MessageHandler, filters

logging.basicConfig(format="%(asctime)s %(levelname)s %(message)s", level=logging.INFO)


async def start(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
    await update.message.reply_text("${ua ? 'Привіт! Надішліть мені повідомлення.' : 'Hi! Send me a message.'}")


async def echo(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
    await update.message.reply_text(update.message.text)


def main() -> None:
    token = os.environ["BOT_TOKEN"]
    app = Application.builder().token(token).build()
    app.add_handler(CommandHandler("start", start))
    app.add_handler(MessageHandler(filters.TEXT & ~filters.COMMAND, echo))
    app.run_polling()


if __name__ == "__main__":
    main()
` }, { name: 'requirements.txt', content: 'python-telegram-bot>=21\n' }];
  }
  if (/todo|задач|список/i.test(t)) {
    return [{ name: 'main.py', content: `"""Command-line to-do manager. Data is stored in tasks.json next to the script.

Usage:
  python main.py add "Buy milk"
  python main.py list
  python main.py done 1
  python main.py remove 1
"""
import json
import sys
from pathlib import Path

DB = Path(__file__).with_name("tasks.json")


def load() -> list[dict]:
    return json.loads(DB.read_text(encoding="utf-8")) if DB.exists() else []


def save(tasks: list[dict]) -> None:
    DB.write_text(json.dumps(tasks, ensure_ascii=False, indent=2), encoding="utf-8")


def show(tasks: list[dict]) -> None:
    if not tasks:
        print("${ua ? 'Список порожній' : 'No tasks yet'}")
    for i, t in enumerate(tasks, 1):
        print(f"{i}. [{'x' if t['done'] else ' '}] {t['text']}")


def main(argv: list[str]) -> int:
    if len(argv) < 2:
        print(__doc__)
        return 1
    cmd, tasks = argv[1], load()
    if cmd == "add" and len(argv) > 2:
        tasks.append({"text": " ".join(argv[2:]), "done": False})
    elif cmd in ("done", "remove") and len(argv) > 2 and argv[2].isdigit() and 0 < int(argv[2]) <= len(tasks):
        idx = int(argv[2]) - 1
        if cmd == "done":
            tasks[idx]["done"] = True
        else:
            tasks.pop(idx)
    elif cmd != "list":
        print(__doc__)
        return 1
    save(tasks)
    show(tasks)
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv))
` }];
  }
  return [{ name: 'main.py', content: `"""${ua ? 'Гра «Вгадай число»' : 'Number guessing game'} — run: python main.py"""
import random


def ask(prompt: str, lo: int, hi: int) -> int:
    while True:
        raw = input(prompt).strip()
        if raw.isdigit() and lo <= int(raw) <= hi:
            return int(raw)
        print(f"${ua ? 'Введіть число від' : 'Enter a number from'} {lo} ${ua ? 'до' : 'to'} {hi}")


def play(lo: int = 1, hi: int = 100, attempts: int = 7) -> None:
    secret = random.randint(lo, hi)
    print(f"${ua ? 'Я загадав число від' : 'I picked a number from'} {lo} ${ua ? 'до' : 'to'} {hi}. ${ua ? 'Спроб' : 'Attempts'}: {attempts}")
    for n in range(1, attempts + 1):
        guess = ask(f"[{n}/{attempts}] > ", lo, hi)
        if guess == secret:
            print(f"${ua ? 'Вірно! Спроб використано' : 'Correct! Attempts used'}: {n}")
            return
        print("${ua ? 'Більше' : 'Higher'}" if guess < secret else "${ua ? 'Менше' : 'Lower'}")
    print(f"${ua ? 'Не вдалося. Було число' : 'Out of tries. The number was'} {secret}")


if __name__ == "__main__":
    while True:
        play()
        if input("${ua ? 'Ще раз? (y/n) ' : 'Play again? (y/n) '}").strip().lower() != "y":
            break
` }, { name: 'README.md', content: `# ${title}\n\nRun with Python 3.9+:\n\n\`\`\`\npython main.py\n\`\`\`\n` }];
}
function tFunction(t, lang) {
  const ua = lang === 'ua';
  const lib = [];
  if (/debounce|дебаунс/i.test(t)) lib.push('debounce');
  if (/throttle|тротл/i.test(t)) lib.push('throttle');
  if (/clone|клон|копі/i.test(t)) lib.push('deepClone');
  if (/форматув|format|дат/i.test(t)) lib.push('formatDate');
  if (/slug|слаг/i.test(t)) lib.push('slugify');
  if (!lib.length) lib.push('debounce', 'throttle', 'slugify');
  const SRC = {
    debounce: `/**
 * Delays calling fn until \`wait\` ms have passed since the last call.
 * @param {Function} fn
 * @param {number} [wait=250]
 * @returns {Function} debounced function with .cancel()
 */
export function debounce(fn, wait = 250) {
  let timer;
  const debounced = function (...args) {
    clearTimeout(timer);
    timer = setTimeout(() => fn.apply(this, args), wait);
  };
  debounced.cancel = () => clearTimeout(timer);
  return debounced;
}`,
    throttle: `/**
 * Calls fn at most once per \`limit\` ms.
 * @param {Function} fn
 * @param {number} [limit=200]
 */
export function throttle(fn, limit = 200) {
  let last = 0, pending;
  return function (...args) {
    const now = Date.now(), left = limit - (now - last);
    if (left <= 0) { last = now; fn.apply(this, args); }
    else { clearTimeout(pending); pending = setTimeout(() => { last = Date.now(); fn.apply(this, args); }, left); }
  };
}`,
    deepClone: `/** Deep-clones plain data (objects, arrays, dates). Functions are kept by reference. */
export function deepClone(value) {
  if (value === null || typeof value !== 'object') return value;
  if (value instanceof Date) return new Date(value);
  if (Array.isArray(value)) return value.map(deepClone);
  return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, deepClone(v)]));
}`,
    formatDate: `/** Formats a date for the given locale, e.g. formatDate(new Date(), '${ua ? 'uk-UA' : 'en-GB'}'). */
export function formatDate(date, locale = '${ua ? 'uk-UA' : 'en-GB'}') {
  return new Intl.DateTimeFormat(locale, { year: 'numeric', month: 'long', day: 'numeric' }).format(new Date(date));
}`,
    slugify: `/** "Hello, World!" -> "hello-world" */
export function slugify(text) {
  return String(text).toLowerCase().normalize('NFKD').replace(/[\\u0300-\\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}`
  };
  const utils = `// utils.js — small dependency-free helpers (ES modules)\n\n${lib.map(n => SRC[n]).join('\n\n')}\n`;
  const demo = `<!DOCTYPE html>
<html lang="${ua ? 'uk' : 'en'}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>utils.js demo</title>
  <style>
    body{font:16px/1.5 system-ui,sans-serif;max-width:560px;margin:40px auto;padding:0 20px;background:#f7f7f5;color:#111}
    @media (prefers-color-scheme:dark){body{background:#0e0e0e;color:#f2f2f0}input,pre{background:#1a1a1a!important;color:#f2f2f0!important}}
    input{width:100%;min-height:46px;padding:0 14px;border-radius:12px;border:1px solid #8884;font:inherit}
    pre{background:#fff;border:1px solid #8884;border-radius:12px;padding:14px;white-space:pre-wrap}
  </style>
</head>
<body>
  <h1>utils.js</h1>
  <p>${ua ? 'Друкуйте — результат оновлюється з затримкою.' : 'Type — the result updates after a delay.'}</p>
  <input id="in" placeholder="Hello, World!" autocomplete="off">
  <pre id="out"></pre>
  <script type="module">
    import * as utils from './utils.js';
    const out = document.getElementById('out');
    const names = Object.keys(utils);
    out.textContent = 'exports: ' + names.join(', ');
    const show = (v) => { out.textContent = 'exports: ' + names.join(', ') + '\\n' + (utils.slugify ? 'slugify: ' + utils.slugify(v) : 'value: ' + v); };
    const handler = utils.debounce ? utils.debounce(show, 300) : show;
    document.getElementById('in').addEventListener('input', e => handler(e.target.value));
  </script>
</body>
</html>
`;
  return [{ name: 'utils.js', content: utils }, { name: 'demo.html', content: demo }];
}
function tCssUi(lang, accent, title) {
  const css = `/* ${title} — glass UI kit (pure CSS) */
:root{--accent:${accent};--bg:#eef0f4;--text:#101114;--glass:rgba(255,255,255,.55);--glass-b:rgba(255,255,255,.8);--shadow:0 20px 50px -24px rgba(20,24,40,.35)}
@media (prefers-color-scheme:dark){:root{--bg:#0d0e11;--text:#f2f3f5;--glass:rgba(30,32,38,.55);--glass-b:rgba(255,255,255,.14);--shadow:0 24px 60px -24px #000}}
*{box-sizing:border-box}
body{margin:0;min-height:100vh;display:grid;place-items:center;padding:24px;font:16px/1.5 system-ui,sans-serif;color:var(--text);background:radial-gradient(60vmax 60vmax at 10% 0%,color-mix(in srgb,var(--accent) 35%,transparent),transparent 60%),radial-gradient(50vmax 50vmax at 100% 100%,color-mix(in srgb,var(--accent) 22%,transparent),transparent 60%),var(--bg)}
.glass{background:var(--glass);border:1px solid var(--glass-b);border-radius:24px;backdrop-filter:blur(18px) saturate(1.4);-webkit-backdrop-filter:blur(18px) saturate(1.4);box-shadow:var(--shadow),inset 0 1px 0 var(--glass-b)}
.card{padding:28px;width:min(420px,100%);display:grid;gap:14px}
.card h2{margin:0;font-size:24px;letter-spacing:-.02em}
.card p{margin:0;opacity:.7}
.btn{display:inline-flex;align-items:center;justify-content:center;min-height:46px;padding:0 22px;border-radius:999px;border:0;background:var(--accent);color:#fff;font:600 15px system-ui;cursor:pointer;transition:transform .2s,box-shadow .2s}
.btn:hover{transform:translateY(-2px);box-shadow:0 12px 28px -12px var(--accent)}
.btn.ghost{background:transparent;color:var(--text);border:1px solid var(--glass-b)}
.chip{display:inline-flex;padding:4px 12px;border-radius:999px;font-size:13px;font-weight:600;background:color-mix(in srgb,var(--accent) 18%,transparent);color:var(--accent);width:max-content}
`;
  const html = `<!DOCTYPE html>
<html lang="${lang === 'ua' ? 'uk' : 'en'}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${esc(title)}</title>
  <link rel="stylesheet" href="styles.css">
</head>
<body>
  <article class="card glass">
    <span class="chip">${lang === 'ua' ? 'Новинка' : 'New'}</span>
    <h2>${esc(title)}</h2>
    <p>${lang === 'ua' ? 'Скляний інтерфейс на чистому CSS: адаптивний, світла й темна тема.' : 'Glass interface in pure CSS: responsive, light and dark theme.'}</p>
    <div style="display:flex;gap:10px;flex-wrap:wrap"><button class="btn">${lang === 'ua' ? 'Почати' : 'Get started'}</button><button class="btn ghost">${lang === 'ua' ? 'Докладніше' : 'Learn more'}</button></div>
  </article>
</body>
</html>
`;
  return [{ name: 'index.html', content: html }, { name: 'styles.css', content: css }];
}

/* ── template selection ───────────────────────────────────── */
const TEMPLATES = [
  { id: 'tg', re: /telegram|телеграм|mini\s?app|міні.?додат|tg\b/i, label: 'Telegram Mini App' },
  { id: 'py', re: /python|пайтон|питон|\.py\b|скрипт на py/i, label: 'Python program' },
  { id: 'snake', re: /змійк|snake|гр[ауи](?![а-яіїєґ])|game|тетріс|пінг|платформер|аркад/i, label: 'Browser game' },
  { id: 'calc', re: /калькулятор|calculator/i, label: 'Calculator' },
  { id: 'todo', re: /todo|to-do|задач|список справ|нотатк|планувальник|task/i, label: 'To-do app' },
  { id: 'restaurant', re: /ресторан|кафе|піцер|бар\b|кав'ярн|restaurant|cafe|pizzeria|bistro|меню/i, label: 'Restaurant website' },
  { id: 'portfolio', re: /портфоліо|portfolio|резюме|візитк|cv\b/i, label: 'Portfolio website' },
  { id: 'css', re: /\bcss\b|css-дизайн|кнопк|карточк|картк|скляни|glass/i, label: 'CSS design' },
  { id: 'fn', re: /функці|function|debounce|throttle|компонент|component|utils|helper|хелпер|утилі/i, label: 'JavaScript module' },
  { id: 'landing', re: /лендінг|landing|сайт|website|веб|html|сторінк|page|інтерфейс|interface|ui\b|додаток|застосунок|app\b|javascript|\bjs\b/i, label: 'Landing website' }
];
const CREATE_RE = /(створ|зроби|зробити|напиши|написати|згенеру|розроб|збуд|побуд|make|create|build|write|generate|develop|code)/i;
const CODE_NOUN_RE = /(сайт|веб|website|web\s?site|html|css|javascript|\bjs\b|python|пайтон|питон|програм|застосун|додат|міні.?додат|mini\s?app|telegram|телеграм|гр[ауи](?![а-яіїєґ])|game|інтерфейс|interface|компонент|component|функці|function|калькулятор|calculator|todo|лендінг|landing|портфоліо|portfolio|ui\b|сторінк|page|скрипт|script|бот(?![а-яіїєґ])|bot\b|app\b)/i;

function matchTemplate(t) { return (TEMPLATES.find(x => x.re.test(t)) || TEMPLATES[TEMPLATES.length - 1]); }

function generate(text) {
  const lang = hasCyr(text) ? 'ua' : 'en';
  const tpl = matchTemplate(text);
  const exact = TEMPLATES.some(x => x.re.test(text) && x.id !== 'landing') || /лендінг|landing|сайт|website|веб/i.test(text);
  const color = pickColor(text, null);
  const q = quotedName(text);
  let files, name, title, desc, accent;
  const defAccent = { restaurant: '#c8553d', landing: '#2f6bff', portfolio: '#111111', todo: '#2f6bff', calc: '#f08a24', snake: '#2f9e63', tg: '#2aa1e8', css: '#7a4dff' }[tpl.id] || '#2f6bff';
  accent = color || defAccent;
  const T_ = lang === 'ua';
  switch (tpl.id) {
    case 'restaurant': { const brand = q || (T_ ? 'Maison Verre' : 'Maison Verre'); title = brand; name = 'restaurant-website'; desc = T_ ? 'Адаптивний сайт ресторану: меню з фільтром, бронювання, світла й темна тема.' : 'Responsive restaurant site: filterable menu, reservation form, light and dark theme.'; files = tRestaurant(text, lang, accent, brand); break; }
    case 'portfolio': { const brand = q || (T_ ? 'Олена Коваль' : 'Alex Morgan'); title = brand; name = 'portfolio-website'; desc = T_ ? 'Адаптивне портфоліо з роботами, блоком «про мене» та формою контакту.' : 'Responsive portfolio with work, about section and contact form.'; files = tPortfolio(text, lang, accent, brand); break; }
    case 'landing': { const brand = q || (T_ ? 'Nova' : 'Nova'); title = brand; name = 'landing-website'; desc = T_ ? 'Адаптивний лендінг: можливості, ціни, FAQ і форма контакту.' : 'Responsive landing page: features, pricing, FAQ and contact form.'; files = tLanding(text, lang, accent, brand); break; }
    case 'todo': title = q || (T_ ? 'Мої задачі' : 'My Tasks'); name = 'todo-app'; desc = T_ ? 'Список задач із фільтрами та збереженням у localStorage.' : 'To-do list with filters and localStorage persistence.'; files = tTodo(lang, accent, title); break;
    case 'calc': title = q || (T_ ? 'Калькулятор' : 'Calculator'); name = 'calculator'; desc = T_ ? 'Калькулятор із безпечним парсером виразів (без eval) та підтримкою клавіатури.' : 'Calculator with a safe expression parser (no eval) and keyboard support.'; files = tCalc(lang, accent, title); break;
    case 'snake': title = q || (T_ ? 'Змійка' : 'Snake'); name = 'snake-game'; desc = T_ ? 'Гра «Змійка» на canvas: клавіатура, свайпи, рекорд у localStorage.' : 'Canvas Snake game: keyboard, swipe controls, saved best score.'; files = tSnake(lang, accent, title); break;
    case 'tg': title = q || 'Mini App'; name = 'telegram-mini-app'; desc = T_ ? 'Стартовий Telegram Mini App із темою Telegram, MainButton та haptic-відгуком.' : 'Telegram Mini App starter with Telegram theme, MainButton and haptics.'; files = tTelegram(lang, accent, title); break;
    case 'py': title = q || 'Python'; name = 'python-program'; desc = T_ ? 'Python-програма (запускається локально: python main.py).' : 'Python program (run locally: python main.py).'; files = tPython(text, lang, title); break;
    case 'css': title = q || (T_ ? 'Glass UI' : 'Glass UI'); name = 'css-design'; desc = T_ ? 'Скляний UI-набір на чистому CSS зі світлою й темною темою.' : 'Glass UI kit in pure CSS with light and dark theme.'; files = tCssUi(lang, accent, title); break;
    case 'fn': title = q || 'utils.js'; name = 'js-module'; desc = T_ ? 'Модуль JavaScript із документованими функціями та демо-сторінкою.' : 'JavaScript module with documented helpers and a demo page.'; files = tFunction(text, lang); break;
  }
  const kind = tpl.id === 'py' ? 'py' : tpl.id === 'fn' ? 'js' : 'web';
  return { name, title, desc, kind, template: tpl.id, label: tpl.label, files, exact, lang, accent };
}

/* ═══════════ Editing (deterministic, local) ═══════════ */
const clone = files => files.map(f => ({ ...f }));
function setAccent(files, color) {
  let n = 0;
  files.forEach(f => { if (/\.(css|html)$/.test(f.name)) { const c = f.content.replace(/--accent\s*:\s*#[0-9a-f]{3,8}/gi, () => { n++; return '--accent:' + color; }); f.content = c; } });
  return n;
}
function editProject(p, text) {
  const t = text.toLowerCase(), files = clone(p.files), log = [], lang = hasCyr(text) ? 'ua' : 'en', ua = lang === 'ua';
  const html = files.find(f => f.name === 'index.html') || files.find(f => /\.html$/.test(f.name));
  const css = files.find(f => /\.css$/.test(f.name));
  let intent = 'unknown';
  if (/поясн|explain|як працю|що роби|розпиши|опиши/.test(t)) intent = 'explain';
  else if (/виправ|помилк|баг|fix|bug|не працю|debug|перевір/.test(t)) intent = 'fix';
  else if (/оптиміз|пришвидш|optimi[sz]|мініф|minify|швидш/.test(t)) intent = 'optimize';
  else if (/продовж|continue|далі|що ще|next step|подальш/.test(t)) intent = 'continue';
  else if (/додай|додати|add\b|включи|вставь|вставити|з'яви/.test(t)) intent = 'add';
  else if (/дизайн|колір|кольор|тем[аиуі]|стиль|шрифт|accent|color|colour|theme|rename|назв|перейменуй|светл|темн|світл|dark|light/.test(t)) intent = 'design';

  if (intent === 'explain') return { intent, files: null, text: explain(p, ua) };
  if (intent === 'continue') return { intent, files: null, text: nextSteps(p, ua) };

  if (intent === 'design' || intent === 'add') {
    const c = pickColor(text, null);
    if (c && /(колір|кольор|акцент|color|colour|accent|зроби.*(синім|червоним|зеленим)|на\s+#)/i.test(text) || (intent === 'design' && c)) {
      const n = setAccent(files, c); if (n) log.push(ua ? 'Акцентний колір змінено на ' + c : 'Accent colour changed to ' + c);
    }
    if (/темн|dark/.test(t) && !/перемикач|toggle|кнопк/.test(t) && html && /<html[^>]*>/.test(html.content)) {
      html.content = html.content.replace(/<html([^>]*?)(\sdata-theme="[^"]*")?>/, '<html$1 data-theme="dark">'); log.push(ua ? 'Темну тему встановлено за замовчуванням' : 'Dark theme set as default');
    } else if (/світл|light/.test(t) && !/перемикач|toggle/.test(t) && html && /<html[^>]*>/.test(html.content)) {
      html.content = html.content.replace(/<html([^>]*?)(\sdata-theme="[^"]*")?>/, '<html$1 data-theme="light">'); log.push(ua ? 'Світлу тему встановлено за замовчуванням' : 'Light theme set as default');
    }
    const nm = quotedName(text);
    if (nm && /назв|rename|перейменуй|name|title|заголов/.test(t) && html) {
      const old = p.title;
      files.forEach(f => { if (/\.(html|js|css|md)$/.test(f.name) && old) f.content = f.content.split(old).join(nm); });
      log.push(ua ? 'Назву «' + old + '» замінено на «' + nm + '»' : 'Renamed "' + old + '" to "' + nm + '"');
    }
  }
  if (intent === 'add' && html && css && /<\/main>/.test(html.content)) {
    const L = T[lang];
    if (/відгук|testimonial|review|рекомендац/.test(t) && !/id="reviews"/.test(html.content)) {
      html.content = html.content.replace('</main>', `<section id="reviews" class="alt"><div class="wrap"><p class="eyebrow">${ua ? 'Відгуки' : 'Reviews'}</p><h2>${ua ? 'Нас люблять' : 'People love it'}</h2><div class="cards">${(ua ? [['Неймовірно зручно та красиво.', 'Марія К.'], ['Швидко, чітко, без зайвого.', 'Андрій П.'], ['Рекомендую всім друзям.', 'Софія Л.']] : [['Beautiful and genuinely easy to use.', 'Maria K.'], ['Fast, clear, nothing extra.', 'Andrew P.'], ['Recommended it to all my friends.', 'Sophie L.']]).map(([q, a]) => `<blockquote class="card quote reveal">${q}<small>${a}</small></blockquote>`).join('')}</div></div></section>\n  </main>`);
      log.push(ua ? 'Додано секцію «Відгуки»' : 'Added a Reviews section');
    }
    if (/faq|питання|запитання/.test(t) && !/id="faq"/.test(html.content)) {
      const R = L.land;
      html.content = html.content.replace('</main>', `<section id="faq" class="alt"><div class="wrap faq"><p class="eyebrow">FAQ</p><h2>${esc(R.qH)}</h2>${R.faq.map(([q, a]) => `<details><summary>${esc(q)}</summary><p>${esc(a)}</p></details>`).join('')}</div></section>\n  </main>`);
      log.push(ua ? 'Додано секцію FAQ' : 'Added an FAQ section');
    }
    if (/форм|контакт|form|contact|зворотн/.test(t) && !/<form/.test(html.content)) {
      const f = L.land.f;
      html.content = html.content.replace('</main>', `<section id="contact"><div class="wrap split"><div><p class="eyebrow">${esc(L.land.cE)}</p><h2>${esc(L.land.cH)}</h2></div><form class="form" novalidate data-ok="${esc(f.ok)}" data-error="${esc(f.err)}">${field(f.name, 'name')}${field(f.email, 'email', 'email')}<label>${esc(f.msg)}<textarea name="message" required></textarea></label><button class="btn" type="submit">${esc(f.send)}</button><p class="form-msg" role="status"></p></form></div></section>\n  </main>`);
      log.push(ua ? 'Додано форму зворотного зв\'язку' : 'Added a contact form');
    }
    if (/вгору|наверх|scroll.?top|back.?to.?top/.test(t) && !/id="toTop"/.test(html.content)) {
      html.content = html.content.replace('</body>', `  <a id="toTop" href="#top" aria-label="${ua ? 'Вгору' : 'Back to top'}">&uarr;</a>\n</body>`);
      css.content += '\n#toTop{position:fixed;right:18px;bottom:18px;width:46px;height:46px;border-radius:50%;background:var(--accent);color:#fff;display:grid;place-items:center;text-decoration:none;font-size:20px;box-shadow:0 10px 24px -10px var(--accent);z-index:30}\n';
      log.push(ua ? 'Додано кнопку «Вгору»' : 'Added a back-to-top button');
    }
    if (/анімац|animation|animate/.test(t) && !/@keyframes float/.test(css.content)) {
      css.content += '\n/* Added: subtle floating animation */\n@keyframes float{0%,100%{transform:translateY(0)}50%{transform:translateY(-10px)}}\n.hero-art{animation:float 7s ease-in-out infinite}\n@media (prefers-reduced-motion:reduce){.hero-art{animation:none}}\n';
      log.push(ua ? 'Додано плавну анімацію героя' : 'Added a gentle hero animation');
    }
  }
  if (intent === 'fix') {
    const r = analyze(files, true, ua); log.push(...r.fixed);
    return { intent, files: r.changed ? files : null, log, text: r.report };
  }
  if (intent === 'optimize') {
    const r = optimize(files, ua); log.push(...r.log);
    return { intent, files: r.changed ? files : null, log, text: r.report };
  }
  if (!log.length) return { intent, files: null, log, text: null };
  return { intent, files, log, text: null };
}

function analyze(files, fix, ua) {
  const issues = [], fixed = []; let changed = false;
  files.forEach(f => {
    if (/\.js$/.test(f.name) && !/^\s*(import|export)\b/m.test(f.content)) {
      try { new Function(f.content); } catch (e) { issues.push(`${f.name}: ${ua ? 'синтаксична помилка' : 'syntax error'} — ${e.message}`); }
    }
    if (/\.css$/.test(f.name)) {
      const stripped = f.content.replace(/\/\*[\s\S]*?\*\//g, ''), o = (stripped.match(/{/g) || []).length, c = (stripped.match(/}/g) || []).length;
      if (o !== c) issues.push(`${f.name}: ${ua ? 'незбалансовані фігурні дужки' : 'unbalanced braces'} ({ ${o} / } ${c})`);
    }
    if (/\.json$/.test(f.name)) { try { JSON.parse(f.content); } catch (e) { issues.push(`${f.name}: JSON — ${e.message}`); } }
    if (/\.html?$/.test(f.name)) {
      let c = f.content;
      if (!/<html[^>]*\blang=/i.test(c)) { issues.push(`${f.name}: ${ua ? 'немає атрибута lang у <html>' : 'missing lang attribute on <html>'}`); if (fix) { c = c.replace(/<html/i, '<html lang="' + (ua ? 'uk' : 'en') + '"'); fixed.push(`${f.name}: ${ua ? 'додано lang' : 'added lang'}`); } }
      if (!/name=["']viewport["']/i.test(c)) { issues.push(`${f.name}: ${ua ? 'немає meta viewport (погана адаптивність)' : 'missing meta viewport'}`); if (fix) { c = c.replace(/<head[^>]*>/i, m => m + '\n  <meta name="viewport" content="width=device-width, initial-scale=1">'); fixed.push(`${f.name}: ${ua ? 'додано meta viewport' : 'added meta viewport'}`); } }
      if (/<img\b(?![^>]*\balt=)[^>]*>/i.test(c)) { issues.push(`${f.name}: ${ua ? '<img> без alt' : '<img> without alt'}`); if (fix) { c = c.replace(/<img\b(?![^>]*\balt=)/gi, '<img alt=""'); fixed.push(`${f.name}: ${ua ? 'додано alt' : 'added alt'}`); } }
      if (/target=["']_blank["'](?![^>]*rel=)/i.test(c)) { issues.push(`${f.name}: ${ua ? 'target="_blank" без rel="noopener"' : 'target="_blank" without rel="noopener"'}`); if (fix) { c = c.replace(/target=["']_blank["'](?![^>]*rel=)/gi, 'target="_blank" rel="noopener noreferrer"'); fixed.push(`${f.name}: rel="noopener"`); } }
      const ids = {}; (c.match(/\sid=["']([^"']+)["']/g) || []).forEach(m => { const id = m.replace(/.*=["']|["']/g, ''); ids[id] = (ids[id] || 0) + 1; });
      Object.keys(ids).filter(k => ids[k] > 1).forEach(k => issues.push(`${f.name}: ${ua ? 'дубльований id' : 'duplicate id'} "${k}"`));
      const stack = [], VOID = /^(area|base|br|col|embed|hr|img|input|link|meta|source|track|wbr|!doctype)$/i;
      const noScript = c.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>|<!--[\s\S]*?-->/gi, '');
      const re = /<(\/?)([a-z][a-z0-9-]*)\b[^>]*?(\/?)>/gi; let m, bad = false;
      while ((m = re.exec(noScript))) { const [, close, tag, self] = m; if (VOID.test(tag) || self) continue; if (!close) stack.push(tag.toLowerCase()); else { const top = stack.pop(); if (top !== tag.toLowerCase()) { bad = true; issues.push(`${f.name}: ${ua ? 'незакритий або зайвий тег' : 'unclosed or stray tag'} <${top || tag}>`); break; } } }
      if (!bad && stack.length) issues.push(`${f.name}: ${ua ? 'незакритий тег' : 'unclosed tag'} <${stack.pop()}>`);
      // local references that don't exist
      (c.match(/(?:src|href)=["']([^"'#:]+)["']/g) || []).forEach(m2 => { const ref = m2.replace(/.*=["']|["']$/g, ''); if (!/^(https?:|\/\/|data:|mailto:|tel:)/.test(ref) && !files.some(x => x.name === ref.replace(/^\.\//, ''))) issues.push(`${f.name}: ${ua ? 'посилається на неіснуючий файл' : 'references a missing file'} "${ref}"`); });
      if (c !== f.content) { f.content = c; changed = true; }
    }
  });
  const remaining = issues.filter(i => !fixed.some(x => i.startsWith(x.split(':')[0]) && /lang|viewport|alt|noopener/.test(x) && /lang|viewport|alt|noopener|rel/.test(i)));
  const rep = [];
  rep.push(ua ? `Перевірив ${files.length} файл(ів) статичним аналізом (синтаксис JS без запуску, баланс CSS/HTML, доступність, посилання).` : `Checked ${files.length} file(s) with static analysis (JS syntax without running it, CSS/HTML balance, accessibility, references).`);
  if (!issues.length) rep.push('', ua ? '**Проблем не знайдено.** Це не гарантує відсутність логічних помилок — для глибокого аналізу потрібен підключений AI backend.' : '**No problems found.** This does not rule out logic bugs — deeper review needs a connected AI backend.');
  else {
    rep.push('', (ua ? '**Знайдено:**' : '**Found:**'), ...issues.map(i => '- ' + i));
    if (fixed.length) rep.push('', ua ? '**Виправлено автоматично:**' : '**Fixed automatically:**', ...fixed.map(i => '- ' + i));
    if (remaining.length && !fixed.length) rep.push('', ua ? 'Автоматично такі пункти не виправляються — потрібне ручне редагування у редакторі або AI backend.' : 'These cannot be fixed automatically — edit them in the editor or use an AI backend.');
  }
  return { issues, fixed, report: rep.join('\n'), changed };
}

function minCss(s) { return s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\s+/g, ' ').replace(/\s*([{};:,>])\s*/g, '$1').replace(/;}/g, '}').trim(); }
function optimize(files, ua) {
  const log = []; let changed = false;
  files.slice().forEach(f => {
    if (/\.html?$/.test(f.name)) {
      let c = f.content;
      c = c.replace(/<img\b(?![^>]*\bloading=)/gi, () => { return '<img loading="lazy"'; });
      c = c.replace(/<script\b(?![^>]*\b(defer|async|type=["']module["'])\b)([^>]*\bsrc=)/gi, '<script defer$2');
      if (c !== f.content) { log.push(`${f.name}: ${ua ? 'додано loading="lazy" / defer' : 'added loading="lazy" / defer'}`); f.content = c; changed = true; }
    }
    if (/\.css$/.test(f.name) && !/\.min\.css$/.test(f.name)) {
      const m = minCss(f.content), name = f.name.replace(/\.css$/, '.min.css');
      if (m.length < f.content.length * 0.97 && !files.some(x => x.name === name)) {
        files.push({ name, content: m }); changed = true;
        log.push(`${name}: ${U.kb(U.bytes(f.content))} → ${U.kb(U.bytes(m))}`);
        files.filter(x => /\.html?$/.test(x.name)).forEach(h2 => { h2.content = h2.content.replace('href="' + f.name + '"', 'href="' + name + '"'); });
      }
    }
  });
  const rep = log.length ? [ua ? 'Оптимізація виконана (безпечні перетворення, поведінка не змінюється):' : 'Optimisation done (safe transforms, behaviour unchanged):', '', ...log.map(l => '- ' + l)] : [ua ? 'Нічого безпечно оптимізувати автоматично: проєкт уже компактний.' : 'Nothing safe left to optimise automatically: the project is already compact.'];
  return { log, report: rep.join('\n'), changed };
}

function explain(p, ua) {
  const out = [ua ? `**${p.title}** — структура проєкту (статичний аналіз коду):` : `**${p.title}** — project structure (static code analysis):`, ''];
  p.files.forEach(f => {
    const lines = f.content.split('\n').length, ln = U.langOf(f.name), c = f.content;
    let info = '';
    if (ln === 'js') { const fn = [...new Set((c.match(/function\s+([A-Za-z_$][\w$]*)/g) || []).map(x => x.replace(/function\s+/, '')))].slice(0, 8); const ev = [...new Set((c.match(/addEventListener\(\s*['"](\w+)/g) || []).map(x => x.replace(/.*['"]/, '')))]; info = (fn.length ? (ua ? 'функції: ' : 'functions: ') + fn.join(', ') + '; ' : '') + (ev.length ? (ua ? 'події: ' : 'events: ') + ev.join(', ') + '; ' : '') + (/localStorage/.test(c) ? (ua ? 'зберігає дані в localStorage' : 'uses localStorage') : ''); }
    else if (ln === 'css') { const sel = (c.replace(/\/\*[\s\S]*?\*\//g, '').match(/[^{}]+(?=\{)/g) || []).length; const vars = [...new Set((c.match(/--[\w-]+(?=\s*:)/g) || []))].slice(0, 6); info = (ua ? `правил: ${sel}` : `${sel} rules`) + (vars.length ? '; ' + (ua ? 'змінні: ' : 'variables: ') + vars.join(', ') : '') + (/@media/.test(c) ? '; ' + (ua ? 'адаптивність через @media' : 'responsive via @media') : ''); }
    else if (ln === 'html') { const sec = (c.match(/<(section|header|footer|main|nav|form)\b/g) || []).length; const ids = (c.match(/\sid="/g) || []).length; info = (ua ? `семантичних блоків: ${sec}; елементів з id: ${ids}` : `${sec} semantic blocks; ${ids} elements with id`); }
    else if (ln === 'py') { const fn = (c.match(/^\s*def\s+(\w+)/gm) || []).map(x => x.replace(/\s*def\s+/, '')); info = fn.length ? (ua ? 'функції: ' : 'functions: ') + fn.join(', ') : ''; }
    out.push(`- \`${f.name}\` — ${lines} ${ua ? 'рядків' : 'lines'}, ${U.kb(U.bytes(c))}${info ? '. ' + info : ''}`);
  });
  out.push('', ua ? 'Це опис, отриманий розбором коду. Розгорнуте пояснення логіки «своїми словами» потребує підключеного AI backend.' : 'This description comes from parsing the code. A narrative explanation of the logic needs a connected AI backend.');
  return out.join('\n');
}
function nextSteps(p, ua) {
  const ideas = Projects.isWeb(p) ? (ua ? ['Змінити акцентний колір: «зроби акцент зеленим»', 'Додати секцію: «додай відгуки», «додай FAQ», «додай форму»', 'Перевірити помилки: «виправ помилки»', 'Зменшити розмір: «оптимізуй код»', 'Відкрити Preview і перевірити Mobile-вигляд'] : []) : (ua ? ['Пояснити структуру: «поясни код»', 'Перевірити помилки: «виправ помилки»'] : []);
  return (ua ? `Проєкт **${p.title}** (версія ${p.version}, ${p.files.length} файл(ів)). Що можна зробити далі:` : `Project **${p.title}** (version ${p.version}, ${p.files.length} file(s)). Next steps:`) + '\n\n' + ideas.map(i => '- ' + i).join('\n');
}

GL.Projects = Projects;
GL.Codegen = { generate, editProject, analyze, explain, matchTemplate, CREATE_RE, CODE_NOUN_RE, hasCyr, TEMPLATES };
})();
