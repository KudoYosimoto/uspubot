const { InlineKeyboard } = require("grammy");

const prisma = require("../../database/client");
const { present, answerQuiet } = require("../ui");
const { showDisconnectConfirm } = require("../home");

async function disconnect(ctx) {
  const telegramId = BigInt(ctx.from.id);

  const updated = await prisma.moodleAccount.updateMany({
    where: {
      user: { telegramId },
      status: { in: ["ACTIVE", "ERROR"] },
    },
    data: { status: "DISCONNECTED" },
  });

  if (!updated.count) {
    return present(
      ctx,
      "Активное подключение Moodle не найдено.",
      new InlineKeyboard()
        .text("🔗 Подключить Moodle", "connect:start")
        .row()
        .text("🏠 Меню", "menu:home")
    );
  }

  return present(
    ctx,
    "🔌 Аккаунт Moodle отключён.\nСинхронизация остановлена. Подключить можно снова в любой момент.",
    new InlineKeyboard()
      .text("🔗 Подключить снова", "connect:start")
      .row()
      .text("🏠 Меню", "menu:home")
  );
}

function registerDisconnectCommand(bot) {
  bot.command("disconnect", ctx => showDisconnectConfirm(ctx));

  bot.callbackQuery("settings:disconnect", async ctx => {
    await answerQuiet(ctx);
    await showDisconnectConfirm(ctx);
  });

  bot.callbackQuery("menu:disconnect", async ctx => {
    await answerQuiet(ctx);
    await showDisconnectConfirm(ctx);
  });

  bot.callbackQuery("disconnect:yes", async ctx => {
    await answerQuiet(ctx);
    await disconnect(ctx);
  });
}

module.exports = registerDisconnectCommand;
module.exports.disconnect = disconnect;
