require("./prisma-prepare");

console.log("Запуск приложения...");

const bot = require("./bot/bot");
const prisma = require("./database/client");
const { syncAllAccounts } = require("./moodle/sync");
const { sendPendingNotifications } = require("./bot/notify");

const SYNC_INTERVAL = 5 * 60 * 1000;

let schedulerTimer = null;
let isSyncRunning = false;
let isStopping = false;

async function runScheduledSync() {
  if (isSyncRunning || isStopping) {
    console.log("Синхронизация уже выполняется. Пропускаю запуск.");
    return;
  }

  isSyncRunning = true;

  console.log("Начинаю автоматическую синхронизацию Moodle...");

  try {
    const results = await syncAllAccounts();

    for (const result of results) {
      if (result.error) {
        console.error(
          `Ошибка аккаунта ${result.accountId}:`,
          result.error
        );
        continue;
      }

      const account = await prisma.moodleAccount.findUnique({
        where: { id: result.accountId },
        include: { user: true },
      });

      if (!account || account.status !== "ACTIVE") continue;

      const sent = await sendPendingNotifications(
        bot.api,
        account.userId,
        account.user.telegramId
      );

      console.log(
        `Аккаунт ${result.accountId}: ` +
        `курсов ${result.courses}, ` +
        `заданий ${result.assignmentsSaved}, ` +
        `статусов ${result.statusesUpdated}, ` +
        `уведомлений ${sent}, ` +
        `ошибок ${(result.errors || []).length}`
      );
    }

    console.log("Автоматическая синхронизация завершена.");
  } catch (error) {
    console.error("Ошибка автоматической синхронизации:", error);
  } finally {
    isSyncRunning = false;
  }
}

function startScheduler() {
  console.log("Планировщик запущен. Интервал: 5 минут.");

  runScheduledSync();

  schedulerTimer = setInterval(
    runScheduledSync,
    SYNC_INTERVAL
  );
}

async function shutdown() {
  if (isStopping) return;

  isStopping = true;

  console.log("Остановка приложения...");

  if (schedulerTimer) {
    clearInterval(schedulerTimer);
    schedulerTimer = null;
  }

  try {
    await bot.stop();
  } catch (error) {
    console.error("Ошибка остановки бота:", error.message);
  }

  try {
    await prisma.$disconnect();
  } catch (error) {
    console.error("Ошибка отключения базы:", error.message);
  }
}

console.log("Бот создан, запускаю polling...");

bot.api.getMe()
  .then(async me => {
    console.log(`Токен принят. Бот: @${me.username}`);

    await bot.api.setMyCommands([
      { command: "start", description: "Сводка и меню" },
      { command: "connect", description: "Подключить Moodle" },
      { command: "courses", description: "Дисциплины" },
      { command: "assignments", description: "Задания" },
      { command: "notifications", description: "Уведомления" },
      { command: "sync", description: "Обновить данные" },
      { command: "help", description: "Справка" },
    ]);

    return bot.start({
      onStart: botInfo => {
        console.log(`Бот запущен: @${botInfo.username}`);
        startScheduler();
      },
    });
  })
  .catch(error => {
    console.error("Ошибка запуска:", error);
  });

process.once("SIGINT", shutdown);
process.once("SIGTERM", shutdown);
