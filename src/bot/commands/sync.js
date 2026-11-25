const { InlineKeyboard } = require("grammy");

const prisma = require("../../database/client");
const { syncAccount } = require("../../moodle/sync");
const { sendPendingNotifications } = require("../notify");
const { present, answerQuiet } = require("../ui");
const { showHome } = require("../home");

async function runSync(ctx) {
  const telegramId = BigInt(ctx.from.id);

  const user = await prisma.user.findUnique({
    where: { telegramId },
    include: { moodleAccounts: true },
  });

  if (!user || !user.moodleAccounts.length) {
    return present(
      ctx,
      "Сначала подключи Moodle.",
      new InlineKeyboard()
        .text("🔗 Подключить Moodle", "connect:start")
        .row()
        .text("🏠 Меню", "menu:home")
    );
  }

  const account = user.moodleAccounts.find(
    item => item.status === "ACTIVE"
  );

  if (!account) {
    return present(
      ctx,
      "Нет активного подключения Moodle.",
      new InlineKeyboard()
        .text("🔗 Подключить Moodle", "connect:start")
        .row()
        .text("🏠 Меню", "menu:home")
    );
  }

  await present(ctx, "🔄 Синхронизирую данные с Moodle…", new InlineKeyboard());

  try {
    const result = await syncAccount(account.id);

    await sendPendingNotifications(
      ctx.api,
      user.id,
      ctx.chat.id
    );

    if (result.errors.length) {
      await present(
        ctx,
        "✅ Синхронизация завершена, но были ошибки:\n\n" +
        result.errors.slice(0, 5).map(error => `• ${error}`).join("\n"),
        new InlineKeyboard().text("🏠 Меню", "menu:home")
      );
      return;
    }

    await showHome(ctx);
  } catch (error) {
    console.error("Ошибка синхронизации:", error);

    await present(
      ctx,
      `❌ Ошибка синхронизации: ${error.message}`,
      new InlineKeyboard()
        .text("🔁 Повторить", "menu:sync")
        .row()
        .text("🏠 Меню", "menu:home")
    );
  }
}

function registerSyncCommand(bot) {
  bot.command("sync", runSync);

  bot.callbackQuery("menu:sync", async ctx => {
    await answerQuiet(ctx, "Синхронизация");
    await runSync(ctx);
  });
}

module.exports = registerSyncCommand;
