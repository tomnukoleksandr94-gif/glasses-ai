# GLASSES AI

Преміальний AI-асистент у стилі GLASSES: чат, створення зображень, аналіз зображень і режим Coding із редактором коду та live preview. Працює як сайт, як встановлюваний застосунок (PWA) і як офлайн-архів.

Живий сайт: https://tomnukoleksandr94-gif.github.io/glasses-ai/

## Що вміє

| Функція | Без backend (DEMO) | З backend (`server/`) |
|---|---|---|
| Чат | Локальні демо-відповіді за правилами | Реальна модель через OpenAI-сумісний API, streaming через SSE з fallback на звичайний JSON |
| Create Image | Позначений водяним знаком DEMO плейсхолдер, не результат ШІ | Реальна генерація через `/api/image` |
| Analyze Image | Лише реально виміряні дані: розмір, формат, палітра, яскравість; OCR (Tesseract.js, у браузері) за запитом «прочитай текст» | Опис і аналіз через `/api/vision` |
| Coding | Детермінований шаблонний рушій (сайти, ігри, Telegram Mini App, Python, JS-модулі) і локальні правки (колір, секції, оптимізація, пояснення) | Код від моделі через `/api/code` у тому самому форматі файлів |

Спільне для всіх режимів: картки файлів і проєктів (Open, Preview, Download, Share), повноекранний редактор із підсвічуванням, номерами рядків і пошуком, live preview в ізольованому `sandbox` iframe (Desktop/Mobile, Refresh, Fullscreen), завантаження .zip, Web Share API з файлами, теми Light/Dark/Glass, мобільна адаптація.

Принцип чесності: без підключеного backend застосунок не імітує нейромережу. Усе, що є заглушкою, підписане як DEMO.

## Структура

```
index.html            розмітка застосунку
css/app.css           базові стилі GLASSES
css/features.css      інструменти, картки, редактор, preview, Image Studio
js/core.js            ядро: чат, сховище, теми, налаштування, голос, камера
js/f-util.js          підсвічування коду, ZIP, Share, lightbox
js/f-projects.js      сховище проєктів і шаблонний генератор коду
js/f-viewer.js        картки файлів, редактор, live preview
js/f-image.js         генерація зображень і Image Studio
js/f-vision.js        аналіз зображень (локальні виміри, OCR, Vision API)
js/f-tools.js         меню інструментів, розпізнавання намірів, роутер провайдерів
server/server.js      необов'язковий backend без залежностей (Node 18+)
sw.js, manifest.webmanifest, icons/   PWA
```

## Запуск локально

```
python3 -m http.server 8000     # потім відкрити http://localhost:8000
```

## Підключення реального ШІ

Ключі API ніколи не кладуться у фронтенд чи репозиторій.

1. Розгорніть `server/` на будь-якому Node-хостингу (Render, Railway, Fly.io, VPS). Є `Dockerfile` і `render.yaml`.
2. Задайте змінну середовища `OPENAI_API_KEY` (за потреби `OPENAI_BASE_URL`, `CHAT_MODEL`, `FAST_MODEL`, `SMART_MODEL`, `CODE_MODEL`, `VISION_MODEL`, `IMAGE_MODEL`, `ALLOWED_ORIGINS`; див. `server/.env.example`).
3. У застосунку: Settings, AI Backend, вставте URL сервера і натисніть Save & test. Статус покаже, які можливості доступні.

Контракт API:

- `GET /api/health` повертає `{ chat, stream, image, vision, models }`
- `POST /api/chat` приймає `{ messages, mode }` і повертає `{ text, model }`; `mode` — `fast` або `smart`
- `POST /api/chat/stream` приймає `{ messages, mode }` і віддає SSE-події `{ text }`, потім `{ done, model, text }` або `{ error }`
- `POST /api/code` приймає `{ messages, files }` і повертає `{ message, name, title, description, files: [{ name, content }] }`
- `POST /api/vision` приймає `{ question, images: [{ type, data }] }` і повертає `{ text }`
- `POST /api/image` приймає `{ prompt, style, ratio, seed }` і повертає `{ image }` (data URL або URL)

Локально: `OPENAI_API_KEY=... node server/server.js` роздає і сайт, і API на одному порту.

### Безкоштовний варіант (без картки)

- Чат, код і аналіз фото: безкоштовний ключ Google Gemini на aistudio.google.com/apikey. У Render задайте `OPENAI_API_KEY` (ключ Gemini), `OPENAI_BASE_URL=https://generativelanguage.googleapis.com/v1beta/openai`, `CHAT_MODEL=gemini-3.5-flash-lite`, `VISION_MODEL=gemini-3.5-flash-lite`.
- Зображення: за замовчуванням сервер використовує безкоштовний сервіс Pollinations без ключа, ліміт приблизно одне зображення на 45 секунд. Для платного `/images/generations` задайте `IMAGE_PROVIDER=openai`.

## Встановлення як програми

- Chrome, Edge, Android: меню браузера, Install app (або Settings, Get the App, Install).
- iOS Safari: Share, Add to Home Screen.
- Офлайн-архів: завантажте `glasses-ai-offline.zip` зі сторінки Releases і відкрийте `index.html`.

## Обмеження

- Шаблонний рушій Coding не є нейромережею і підтримує обмежений набір типів проєктів.
- Дані (чати, проєкти) зберігаються лише в localStorage браузера.

## English summary

GLASSES AI is a static, installable (PWA) AI assistant UI with chat, image creation, image analysis and a coding mode with file cards, a code viewer and sandboxed live preview. Without a backend everything runs in a clearly labelled DEMO mode; with the optional zero-dependency `server/` it proxies to any OpenAI-compatible API. API keys stay on the server.

Licence: MIT.

## Якість коду / Code quality

Коли підключений backend, режим Coding працює через `/api/code`: детальний системний промпт, випадковий дизайн-напрямок для кожного запиту (щоб сайти не були однотипними), перевірка результату (синтаксис JS, валідність JSON, повнота HTML, відсутність заглушок) і до двох автоматичних виправлень. Модель можна змінити змінною `CODE_MODEL` (за замовчуванням `CHAT_MODEL`; для сильнішого коду спробуйте `gemini-3.5-flash`, коли він доступний).

With a backend connected, Coding mode uses a strict system prompt, a random design direction per request, validation and up to two repair rounds. Override the model with `CODE_MODEL`.
