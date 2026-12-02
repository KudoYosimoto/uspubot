# Moodle в Telegram

Бот присылает задания и оценки из Moodle УрГПУ. Node.js, grammY, PostgreSQL.

Живой бот: [@uspustudybot](https://t.me/uspustudybot)

Студент один раз присылает токен Moodle. Бот сразу удаляет это сообщение и хранит токен шифром AES-256-GCM, не текстом. Каждые 5 минут забирает курсы и задания и пишет в Telegram, если появилась работа, сдвинулся срок или поставили оценку. Файл скачивается только с адреса Moodle из настроек.

Смотреть код в таком порядке:

1. `src/bot/commands/connect.js` — приём токена и удаление сообщения.
2. `src/utils/token-crypto.js` — шифрование токена.
3. `src/moodle/sync.js` — опрос Moodle и текст уведомления.
4. `src/bot/files.js` — файл только со своего хоста.

## Как запустить

Нужны Node.js 20 и PostgreSQL.

```bash
npm ci
```

Скопируйте `.env.example` в `.env` и заполните:

- `BOT_TOKEN` — токен бота от BotFather
- `DATABASE_URL` — адрес PostgreSQL
- `MOODLE_URL` — адрес Moodle, без слэша в конце
- `MOODLE_TOKEN_ENCRYPTION_KEY` — 64 hex-символа, один и тот же между перезапусками
- `ADMIN_IDS` — необязательно, числовые id через запятую

```bash
npm start
```

Один процесс на один токен бота. Второй экземпляр с тем же токеном Telegram не примет.
