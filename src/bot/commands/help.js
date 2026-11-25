const { InlineKeyboard } = require("grammy");

const { present, answerQuiet } = require("../ui");

const HELP_TEXT =
  "👋 Я слежу за заданиями Moodle УрГПУ и присылаю уведомления в Telegram.\n\n" +
  "<b>Внизу экрана</b>\n" +
  "Дисциплины, задания, сданные работы и меню.\n\n" +
  "<b>На главном экране</b>\n" +
  "Сводка: сколько не сдано, что горит по срокам, ближайший дедлайн.\n\n" +
  "<b>В задании</b>\n" +
  "Оценка, комментарий и файлы по кнопке. Ссылка открывает работу в Moodle.\n\n" +
  "<b>Команды</b>\n" +
  "/start — меню\n" +
  "/connect — подключить Moodle\n" +
  "/sync — обновить сейчас\n" +
  "/help — справка\n\n" +
  "Проверка Moodle каждые 5 минут.";

async function showHelp(ctx) {
  await present(
    ctx,
    HELP_TEXT,
    new InlineKeyboard().text("🏠 Меню", "menu:home")
  );
}

function registerHelpCommand(bot) {
  bot.command("help", showHelp);

  bot.callbackQuery("menu:help", async ctx => {
    await answerQuiet(ctx);
    await showHelp(ctx);
  });
}

module.exports = registerHelpCommand;
module.exports.showHelp = showHelp;
