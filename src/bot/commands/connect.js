const { InlineKeyboard } = require("grammy");

const MoodleClient = require("../../moodle/client");
const prisma = require("../../database/client");
const { encryptToken } = require("../../utils/token-crypto");
const { syncAccount } = require("../../moodle/sync");
const { sendPendingNotifications } = require("../notify");
const { present, answerQuiet, REPLY_BUTTONS } = require("../ui");
const { showHome } = require("../home");

const waitingForToken = new Set();
const reservedTexts = new Set(Object.values(REPLY_BUTTONS));

async function beginConnect(ctx) {
  const telegramId = BigInt(ctx.from.id);
  waitingForToken.add(telegramId.toString());

  await present(
    ctx,
    "🔐 <b>Подключение аккаунта Moodle</b>\n\n" +
    "1. Открой https://sdo.uspu.ru и войди в аккаунт.\n" +
    "2. Профиль → Настройки → Ключи безопасности\n" +
    "   или https://sdo.uspu.ru/user/managetoken.php\n" +
    "3. Скопируй токен Moodle mobile web service.\n\n" +
    "📨 Отправь токен следующим сообщением.\n" +
    "🔒 Бот сохранит его в зашифрованном виде и попробует удалить сообщение с токеном.",
    new InlineKeyboard().text("❌ Отмена", "connect:cancel")
  );
}

function registerConnectCommand(bot) {
  bot.command("connect", beginConnect);

  bot.callbackQuery("connect:start", async ctx => {
    await answerQuiet(ctx);
    await beginConnect(ctx);
  });

  bot.callbackQuery("connect:cancel", async ctx => {
    waitingForToken.delete(String(ctx.from.id));
    await answerQuiet(ctx, "Подключение отменено");
    await showHome(ctx);
  });

  bot.on("message:text", async (ctx, next) => {
    const telegramId = BigInt(ctx.from.id);
    const key = telegramId.toString();

    if (!waitingForToken.has(key)) {
      return next();
    }

    const token = ctx.message.text.trim();

    if (token.startsWith("/") || reservedTexts.has(token)) {
      waitingForToken.delete(key);
      return next();
    }

    waitingForToken.delete(key);

    try {
      await ctx.api.deleteMessage(ctx.chat.id, ctx.message.message_id);
    } catch {
      console.warn("Не удалось удалить сообщение с токеном");
    }

    try {
      await present(ctx, "⏳ Проверяю подключение к Moodle…", new InlineKeyboard());

      const moodle = new MoodleClient(token);
      const siteInfo = await moodle.getSiteInfo();

      const user = await prisma.user.findUnique({
        where: { telegramId },
      });

      if (!user) {
        throw new Error("Пользователь не найден в базе");
      }

      const encrypted = encryptToken(token);

      await prisma.moodleAccount.updateMany({
        where: {
          userId: user.id,
          NOT: { moodleUserId: siteInfo.userid },
        },
        data: { status: "DISCONNECTED" },
      });

      const account = await prisma.moodleAccount.upsert({
        where: {
          userId_moodleUserId: {
            userId: user.id,
            moodleUserId: siteInfo.userid,
          },
        },
        update: {
          moodleUsername: siteInfo.username || null,
          ...encrypted,
          status: "ACTIVE",
          lastSyncAt: null,
        },
        create: {
          userId: user.id,
          moodleUserId: siteInfo.userid,
          moodleUsername: siteInfo.username || null,
          ...encrypted,
          status: "ACTIVE",
        },
      });

      await present(
        ctx,
        `✅ Moodle подключён: ${siteInfo.fullname}\n\n🔄 Загружаю курсы и задания…`,
        new InlineKeyboard()
      );

      await syncAccount(account.id);
      await sendPendingNotifications(ctx.api, user.id, ctx.chat.id);
      await showHome(ctx);
    } catch (error) {
      console.error("Ошибка подключения Moodle:", error.message);

      await present(
        ctx,
        "❌ Не удалось подключить Moodle.\n\nПроверь токен и попробуй снова.",
        new InlineKeyboard()
          .text("🔁 Попробовать снова", "connect:start")
          .row()
          .text("🏠 Меню", "menu:home")
      );
    }
  });
}

module.exports = registerConnectCommand;
