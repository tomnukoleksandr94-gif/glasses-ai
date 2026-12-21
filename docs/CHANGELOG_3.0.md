# GLASSES AI 3.0 — changelog першого безпечного етапу

Дата: 21 грудня 2026. Гілка: `glasses-3-core`.

## Реалізовано

### Backend security foundation

- Структуровані JSON-логи з `requestId`, route, status, latency; ключі й тіла запитів не логуються.
- CORS allowlist замість `*`; same-origin дозволено; чужий Origin отримує `403`.
- Trusted proxy handling для Render/Fly або явного `TRUST_PROXY`.
- Псевдонімна identity клієнта через HMAC-хеш IP; сирі IP не зберігаються в usage.
- Sliding-window rate limit на клієнта, а не на весь сервер.
- Добові та місячні квоти в умовних units; окремі добові ліміти для Image і Video.
- Usage accounting: units, requests, tokens in/out, optional cost за `pricing` моделі.
- Persistence квот у `DATA_DIR/usage.json` з атомарним записом; на ephemeral hosting дані не вічні.
- Request size limits для кожного маршруту окремо.
- Request validation для messages, files, images, prompt, ratio, seed, system, max_tokens.
- Exponential backoff з jitter і коректна обробка fatal/retryable provider errors.
- Security headers для API і статичних відповідей.
- Захист від некоректного `decodeURIComponent` і розширений deny-list статичних шляхів.
- Structured error response з `requestId`.

### Model registry and Model Center

- Реєстр моделей із середовища та опційного `MODEL_REGISTRY_JSON`.
- Підтримка OpenAI-compatible провайдерів: OpenAI, Gemini OpenAI endpoint, Groq, OpenRouter, custom HTTPS endpoint.
- Capability detection: chat, stream, code, agent, vision.
- Реальний health probe через provider `/models`; модель `available` лише коли провайдер відповів і явно повернув цю модель.
- Latency, checkedAt, error і статус `verified/unverified/error/unconfigured`.
- Model fallback у chat, code, agent, vision.
- Вибір моделі з Settings → Model Center; Auto routing зберігається локально.
- Usage dashboard у Model Center: день, місяць, units, tokens, optional cost, reset.
- Жодної вигаданої назви моделі або безкоштовності: показується те, що повернув серверний реєстр.
- До реальної перевірки модель підписана `Configured · not checked`, а не `not listed by provider`.
- Прибрано неперевірені твердження про free-plan у Video Studio, README та env-прикладі; актуальні умови слід перевіряти у провайдера.

### Сумісність

- Існуючі Chat, Image, Vision, Video, Coding, Agent, Memory і PWA не переписувалися.
- Старі API-контракти збережено; додано `modelId`, `usage` і нові GET endpoint-и.
- DEMO-позначки не видалялися.
- Service worker отримає нову версію кешу після фінальної перевірки змін.

## Нові endpoint-и

- `GET /api/models` — реєстр без перевірки.
- `GET /api/models?probe=1` — реальна перевірка провайдерів із кешем.
- `GET /api/usage` — поточне використання анонімного клієнта.

## Змінені файли

- `server/server.js`
- `server/lib/security.js` (новий)
- `server/lib/models.js` (новий)
- `server/lib/validate.js` (новий)
- `js/f-tools.js`
- `css/features.css`
- `tests/server/api.test.js` (новий)
- `tests/server/security.test.js` (новий)
- `server/.env.example`
- `render.yaml`
- `README.md`
- `docs/AUDIT_3.0.md` (новий)
- `docs/CHANGELOG_3.0.md` (новий)
- `sw.js` (версія кешу)

## Що реально пройшло

- `node --test tests/server/api.test.js`: 4/4.
- `node --test tests/server/security.test.js`: 3/3.
- `node --check` для всіх змінених JS-файлів.
- Перевірка CORS, health, provider probe, fallback, валідації, rate limit, daily quota, usage accounting на локальному mock provider.

## Що не пройшло або не запускалося

- Реальні платні моделі не викликалися під час розробки: немає підтвердження витрат і окремих ключів у тестовому середовищі.
- Browser UI Model Center ще потребує фінальної візуальної перевірки в браузері після складання.
- Повний набір 10 Coding Agent benchmark-задач не запускався: для нього потрібен реальний coding backend і явний дозвіл на витрати.
- Акаунти, cloud sync, web research, document parsing, vector memory, Git workflow і container sandbox не реалізовані в цьому етапі.

## Що потребує API keys

- Chat, Vision, Coding Agent, Agent: `OPENAI_API_KEY` для основного OpenAI-compatible провайдера або ключі з `MODEL_REGISTRY_JSON`.
- Image: Pollinations працює без ключа; `IMAGE_PROVIDER=openai` потребує `OPENAI_API_KEY` і платного доступу до Images API.
- Video: `MAGIC_HOUR_API_KEY` і `ENABLE_VIDEO=1`.
- Майбутній Web Search: ключ конкретного search-провайдера, який ще не вибрано.

## Що потребує платного провайдера

- OpenAI Images API, якщо вимкнено Pollinations.
- Magic Hour credits для відео.
- Будь-яка модель із `pricing` у реєстрі, якщо її провайдер платний.
