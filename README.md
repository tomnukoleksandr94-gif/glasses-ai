# GLASSES AI

Преміальний AI-асистент у стилі GLASSES: чат, створення зображень, аналіз зображень і режим Coding із редактором коду та live preview. Працює як сайт, як встановлюваний застосунок (PWA) і як офлайн-архів.

Живий сайт: https://tomnukoleksandr94-gif.github.io/glasses-ai/

## Що вміє

| Функція | Без backend (DEMO) | З backend (`server/`) |
|---|---|---|
| Чат | Локальні демо-відповіді за правилами | Реальна модель через OpenAI-сумісний API, streaming через SSE з fallback на звичайний JSON |
| Create Image | Позначений водяним знаком DEMO плейсхолдер, не результат ШІ | Реальна генерація через `/api/image` |
| Analyze Image | Лише реально виміряні дані: розмір, формат, палітра, яскравість; OCR (Tesseract.js, у браузері) за запитом «прочитай текст» | Опис і аналіз через `/api/vision` |
| Video Studio | Недоступний: жодного GIF, слайдшоу чи статичного зображення замість відео | Реальні async-задачі Magic Hour; увімкнення явно через backend env, лише 480p-конфігурації, дозволені провайдером |
| Memory | Локальна база памʼяті в IndexedDB: зберігає нотатки з чатів, факти після «Запамʼятай, що …», показує їх у Settings і дозволяє забути | Релевантні спогади додаються до наступного запиту в підключену модель; поточна модель не отримує всю базу, лише кілька коротких фрагментів. Деталі — [docs/MEMORY.md](docs/MEMORY.md) |
| Coding | Детермінований шаблонний рушій (сайти, ігри, Telegram Mini App, Python, JS-модулі) і локальні правки (колір, секції, оптимізація, пояснення) | Coding Agent: читання проєкту, план, правки через інструменти, реальні перевірки, виправлення помилок і diff перед застосуванням; режими Ask, Plan, Code, Auto. Деталі та чесні обмеження — [docs/CODE_ENGINE.md](docs/CODE_ENGINE.md) |
| Agent | Недоступний: чесно повідомляє, що потрібен AI backend, і не підставляє шаблон | Автономний агент для великих проєктів: читає проєкт, планує, створює файли пакетно, перевіряє результат і виправляє помилки; глибина Fast, Balanced або Deep з різними лімітами кроків, контексту й самоперевіркою в Deep. Деталі — [docs/CODE_ENGINE.md](docs/CODE_ENGINE.md) |
| Model Center | Недоступний без backend | Реєстр реально налаштованих моделей, перевірка провайдера через `/models`, статуси verified/error/unconfigured, вибір моделі або Auto, Usage dashboard. Модель не позначається доступною без успішної перевірки |
| Resilient runs | Не імітує фонову роботу без backend | Активний запуск зберігається локально: якщо сторінку закрито або перезавантажено, після відкриття GLASSES автоматично продовжує його з реальним backend. Коли вкладка живе у фоні, після завершення приходить системне сповіщення. Повністю закритий браузер не може виконувати JavaScript, тому робота не триває без процесу застосунку — вона відновлюється після відкриття |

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
js/f-video.js         Video Studio і клієнтський Video Provider Manager
js/f-vision.js        аналіз зображень (локальні виміри, OCR, Vision API)
js/f-tools.js         меню інструментів, розпізнавання намірів, роутер провайдерів
js/f-memory.js        локальна памʼять чатів (IndexedDB), пошук і контекст
js/f-code-engine.js   Coding і Agent: інструменти, перевірки, режими, глибина мислення, безпечні шляхи
js/f-code-ui.js       панель агента, diff, режими Coding і вибір глибини Agent
js/f-agent-runtime.js збереження активного запуску, відновлення після перезапуску, сповіщення про завершення
css/code.css          стилі агента й анімацій статусів
docs/CODE_ENGINE.md   архітектура, безпека, обмеження, запуск
docs/MEMORY.md        памʼять чатів: зберігання, пошук, приватність
docs/AUDIT_3.0.md     аудит багів, безпеки, DEMO-функцій і відсутніх модулів
docs/CHANGELOG_3.0.md зміни першого безпечного етапу 3.0
tests/code-engine/    набір реальних задач для оцінювання агента
server/server.js      необов'язковий backend без залежностей (Node 18+)
server/lib/           security, model registry, validation
server/video/         серверний Video Provider Manager і Magic Hour provider
sw.js, manifest.webmanifest, icons/   PWA
```

## Запуск локально

```
python3 -m http.server 8000     # потім відкрити http://localhost:8000
```

## Підключення реального ШІ

Ключі API ніколи не кладуться у фронтенд чи репозиторій.

1. Розгорніть `server/` на будь-якому Node-хостингу (Render, Railway, Fly.io, VPS). Є `Dockerfile` і `render.yaml`.
2. Задайте змінну середовища `OPENAI_API_KEY` (за потреби `OPENAI_BASE_URL`, `CHAT_MODEL`, `FAST_MODEL`, `SMART_MODEL`, `CODE_MODEL`, `VISION_MODEL`, `IMAGE_MODEL`, `ALLOWED_ORIGINS`, `QUOTA_SALT`; див. `server/.env.example`).
3. За бажанням задайте `ENABLE_SANDBOX_EXEC=1`, щоб дозволити обмежений sandbox-перевірки синтаксису для Coding Agent (`node --check`, `python -m py_compile`, `JSON.parse`); довільні команди не виконуються. Без цієї змінної агент користується локальними перевірками.
4. Для Video Studio додатково задайте `MAGIC_HOUR_API_KEY` і `ENABLE_VIDEO=1`. Без обох змінних відео-маршрути вимкнені, а студія чесно показує причину. Ключ залишається тільки на сервері.
5. У застосунку: Settings, AI Backend, вставте URL сервера і натисніть Save & test. Статус покаже, які можливості доступні. У Settings, Model Center можна перевірити провайдерів і вибрати модель або Auto.
6. Додаткові моделі можна описати в `MODEL_REGISTRY_JSON`; ключ задається лише назвою env-змінної й ніколи не повертається браузеру.

Контракт API:

- `GET /api/health` повертає `{ chat, stream, image, vision, video, videoProvider, models, usageProtection }`; `modelStatus` явно каже, що модель не перевірена, доки не виконано probe
- `GET /api/models` повертає реєстр моделей без перевірки; `GET /api/models?probe=1` виконує реальний запит до provider `/models`
- `GET /api/usage` повертає використання поточного анонімного клієнта, ліміти й час reset
- `POST /api/chat` приймає `{ messages, mode, modelId }` і повертає `{ text, model, usage }`; `mode` — `fast` або `smart`
- `POST /api/chat/stream` приймає `{ messages, mode }` і віддає SSE-події `{ text }`, потім `{ done, model, text }` або `{ error }`
- `POST /api/code` приймає `{ messages, files }` і повертає `{ message, name, title, description, files: [{ name, content }] }`
- `POST /api/agent` приймає `{ system, messages, role, json, temperature, max_tokens }` і повертає `{ text, model, role, usage }`; використовується Coding Agent і Agent, модель повертається та показується без вигаданих назв
- `POST /api/exec` приймає `{ files, checks }` і повертає результати перевірок; вимкнений (501), доки не задано `ENABLE_SANDBOX_EXEC=1`
- `POST /api/vision` приймає `{ question, images: [{ type, data }] }` і повертає `{ text }`
- `POST /api/image` приймає `{ prompt, style, ratio, seed }` і повертає `{ image }` (data URL або URL)
- `GET /api/video/capabilities` повертає доступність провайдера, підтримувані режими, моделі, тривалості, aspect ratio, audio і resolution; навіть без ключа відповідає `200` з `configured:false`
- `GET /api/video/account` повертає tier і credits підключеного акаунта провайдера без секретів
- `POST /api/video/estimate` приймає параметри відео й повертає `{ credits }` без списання кредитів
- `POST /api/video/generate` приймає text-to-video параметри та `maxCredits`, створює async-задачу й повертає її `id`
- `POST /api/video/image-to-video` приймає ті самі параметри з `image` (PNG/JPEG/WebP data URL) і створює async-задачу
- `GET /api/video/status/:id` повертає статус, помилку або `downloads` завершеної задачі; жоден запит не тримається відкритим на весь час рендеру

### Video Studio

Студія відкривається з меню «+» → Video Studio. Вона показує тільки параметри активної моделі й не пропонує paid-моделі або вищу роздільність. Кнопка Generate спочатку перевіряє орієнтовну вартість, потім показує явне підтвердження з кількістю кредитів; без підтвердження запит на генерацію не надсилається. Після створення задачі застосунок опитує статус короткими запитами. Якщо провайдер не підключений, студія не показує жодного фальшивого відео.

Magic Hour потребує власний акаунт і кредити; GLASSES не купує кредити, не змінює billing settings і не приховує витрати. Студія дозволяє лише конфігурації, явно дозволені сервером. Актуальні тарифи, ліміти й доступність моделей слід перевіряти в документації Magic Hour; наявність ключа не означає наявність кредитів.

Локально: `OPENAI_API_KEY=... node server/server.js` роздає і сайт, і API на одному порту.

### Gemini і Pollinations

- Чат, код і аналіз фото: ключ Google Gemini з aistudio.google.com/apikey. Перед використанням перевірте актуальні умови, квоту й ціну в Google. У Render задайте `OPENAI_API_KEY` (ключ Gemini), `OPENAI_BASE_URL=https://generativelanguage.googleapis.com/v1beta/openai`, `CHAT_MODEL=gemini-3.5-flash-lite`, `VISION_MODEL=gemini-3.5-flash-lite`.
- Зображення: за замовчуванням сервер використовує Pollinations без ключа. Актуальні ліміти й умови перевіряйте в самого сервісу. Для `/images/generations` задайте `IMAGE_PROVIDER=openai`; це платний провайдер, якщо ваш тариф не передбачає іншого.

## Встановлення як програми

- Chrome, Edge, Android: меню браузера, Install app (або Settings, Get the App, Install).
- iOS Safari: Share, Add to Home Screen.
- Офлайн-архів: завантажте `glasses-ai-offline.zip` зі сторінки Releases і відкрийте `index.html`.

## Обмеження

- Шаблонний рушій Coding не є нейромережею і підтримує обмежений набір типів проєктів.
- Квоти зараз привʼязані до анонімного клієнта (хеш IP), а не до акаунта. На Render без persistent disk `usage.json` може очиститися після redeploy.
- Web Search, Deep Research, серверний розбір документів, vector memory, Git workflow і container sandbox ще не реалізовані; деталі в [docs/AUDIT_3.0.md](docs/AUDIT_3.0.md).
- Чати й проєкти зберігаються в localStorage; памʼять чатів — в IndexedDB на цьому пристрої. Вона не синхронізується між пристроями.
- Пошук у памʼяті локальний і ключовий, без векторних embeddings. Він знаходить релевантні фрагменти за словами та свіжістю, а не «розуміє» весь сенс.
- Вебзастосунок не може гарантовано виконувати AI-цикл після повного закриття браузера або зупинки PWA операційною системою. GLASSES зберігає перерваний запуск і відновлює його після відкриття (до двох спроб, протягом 6 годин), але не показує фальшиве завершення, поки процес справді не працював. Сповіщення працюють, лише якщо сторінка ще жива у фоні та користувач дозволив їх у браузері.

## English summary

GLASSES AI is a static, installable (PWA) AI assistant UI with chat, image creation, image analysis, local chat memory and a coding mode with file cards, a code viewer and sandboxed live preview. Without a backend everything runs in a clearly labelled DEMO mode; with the optional zero-dependency `server/` it proxies to any OpenAI-compatible API. API keys stay on the server.

Licence: MIT.

## Якість коду / Code quality

Коли підключений backend, режим Coding працює через `/api/code`: детальний системний промпт, випадковий дизайн-напрямок для кожного запиту (щоб сайти не були однотипними), перевірка результату (синтаксис JS, валідність JSON, повнота HTML, відсутність заглушок) і до двох автоматичних виправлень. Модель можна змінити змінною `CODE_MODEL` (за замовчуванням `CHAT_MODEL`; для сильнішого коду спробуйте `gemini-3.5-flash`, коли він доступний).

With a backend connected, Coding mode uses a strict system prompt, a random design direction per request, validation and up to two repair rounds. Override the model with `CODE_MODEL`.
