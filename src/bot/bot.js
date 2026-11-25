const { Bot } = require("grammy");

const env = require("../config/env");
const prisma = require("../database/client");
const { showHome, showSettings } = require("./home");
const { REPLY_BUTTONS, answerQuiet } = require("./ui");
const { showCourses } = require("./commands/courses");
const { showAssignmentList } = require("./commands/assignments");

const bot = new Bot(env.botToken);
const adminIds = env.adminIds.map(id => BigInt(id));

bot.use(async (ctx, next) => {
  if (!ctx.from) return next();

  const telegramId = BigInt(ctx.from.id);
  const isAdmin = adminIds.includes(telegramId);

  await prisma.user.upsert({
    where: { telegramId },
    update: {
      username: ctx.from.username || null,
      firstName: ctx.from.first_name || null,
    },
    create: {
      telegramId,
      username: ctx.from.username || null,
      firstName: ctx.from.first_name || null,
      role: isAdmin ? "ADMIN" : "STUDENT",
    },
  });

  return next();
});

const registerConnectCommand = require("./commands/connect");
registerConnectCommand(bot);

const registerDisconnectCommand = require("./commands/disconnect");
registerDisconnectCommand(bot);

const registerCoursesCommand = require("./commands/courses");
registerCoursesCommand(bot);

const registerAssignmentsCommand = require("./commands/assignments");
registerAssignmentsCommand(bot);

const registerNotificationsCommand = require("./commands/notifications");
registerNotificationsCommand(bot);

const registerSyncCommand = require("./commands/sync");
registerSyncCommand(bot);

const registerHelpCommand = require("./commands/help");
registerHelpCommand(bot);

bot.command("start", showHome);
bot.command("menu", showHome);
bot.command("settings", showSettings);

bot.callbackQuery("menu:home", async ctx => {
  await answerQuiet(ctx);
  await showHome(ctx);
});

bot.callbackQuery("menu:settings", async ctx => {
  await answerQuiet(ctx);
  await showSettings(ctx);
});

bot.callbackQuery("noop", async ctx => {
  await answerQuiet(ctx);
});

async function fromReplyKeyboard(ctx, handler) {
  try {
    await ctx.deleteMessage();
  } catch {
    // нет права удалить сообщение пользователя
  }

  await handler(ctx);
}

bot.hears(REPLY_BUTTONS.home, ctx => fromReplyKeyboard(ctx, showHome));
bot.hears(REPLY_BUTTONS.courses, ctx => fromReplyKeyboard(ctx, showCourses));
bot.hears(REPLY_BUTTONS.assignments, ctx =>
  fromReplyKeyboard(ctx, () => showAssignmentList(ctx, { filter: "todo" }))
);
bot.hears(REPLY_BUTTONS.history, ctx =>
  fromReplyKeyboard(ctx, () => showAssignmentList(ctx, { filter: "done" }))
);

bot.catch(error => {
  const description = error.error?.description || error.message || "";
  if (/query is too old|query ID is invalid/i.test(description)) {
    return;
  }

  console.error("Ошибка Telegram-бота:", error);
});

module.exports = bot;
