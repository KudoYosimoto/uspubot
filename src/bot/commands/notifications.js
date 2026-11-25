const { InlineKeyboard } = require("grammy");

const prisma = require("../../database/client");
const { formatDate, escapeHtml } = require("../../utils/text");
const { present, rememberList, answerQuiet, addPager } = require("../ui");

const PAGE_SIZE = 5;

async function showNotifications(ctx, page = 0) {
  const telegramId = BigInt(ctx.from.id);
  rememberList(ctx, `notifications:page:${page}`);

  const user = await prisma.user.findUnique({
    where: { telegramId },
    select: { id: true },
  });

  if (!user) {
    return present(ctx, "Пользователь не найден.", new InlineKeyboard()
      .text("🏠 Меню", "menu:home"));
  }

  const total = await prisma.notification.count({
    where: { userId: user.id },
  });

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const currentPage = Math.min(Math.max(0, page), totalPages - 1);

  const notifications = await prisma.notification.findMany({
    where: { userId: user.id },
    orderBy: { createdAt: "desc" },
    skip: currentPage * PAGE_SIZE,
    take: PAGE_SIZE,
  });

  const keyboard = new InlineKeyboard();
  addPager(keyboard, currentPage, totalPages, nextPage =>
    `notifications:page:${nextPage}`
  );
  keyboard.text("🏠 Меню", "menu:home");

  let text = "🔔 <b>История уведомлений</b>\n\n";

  if (!notifications.length) {
    text += "Пока уведомлений нет.\nБот напишет сюда, когда появится новое задание, оценка или комментарий.";
  } else {
    text += notifications.map(notification => (
      `🕒 ${formatDate(notification.createdAt)}\n` +
      escapeHtml(notification.message.slice(0, 500))
    )).join("\n\n──────────────\n\n");
  }

  text += `\n\nСтраница ${currentPage + 1} из ${totalPages}`;

  return present(ctx, text, keyboard);
}

function registerNotificationsCommand(bot) {
  bot.command("notifications", ctx => showNotifications(ctx));

  bot.callbackQuery("menu:notifications", async ctx => {
    await answerQuiet(ctx);
    await showNotifications(ctx, 0);
  });

  bot.callbackQuery(/^notifications:page:(\d+)$/, async ctx => {
    await answerQuiet(ctx);
    await showNotifications(ctx, Number(ctx.match[1]));
  });
}

module.exports = registerNotificationsCommand;
module.exports.showNotifications = showNotifications;
