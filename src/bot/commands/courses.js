const { InlineKeyboard } = require("grammy");

const { getUserCourses } = require("../data");
const { isSubmitted, collectStats } = require("../assignment-state");
const {
  present,
  rememberList,
  answerQuiet,
  courseButtonLabel,
} = require("../ui");

async function showCourses(ctx) {
  const telegramId = BigInt(ctx.from.id);
  const courses = await getUserCourses(telegramId);
  rememberList(ctx, "menu:courses");

  if (!courses.length) {
    const keyboard = new InlineKeyboard()
      .text("🔗 Подключить Moodle", "connect:start")
      .row()
      .text("🏠 Меню", "menu:home");

    return present(
      ctx,
      "📚 Дисциплины не найдены. Подключи Moodle или обнови данные в настройках.",
      keyboard
    );
  }

  const keyboard = new InlineKeyboard();

  for (const course of courses) {
    const stats = collectStats(course.assignments);
    const nearestDue = course.assignments
      .filter(item => !isSubmitted(item.submission) && item.dueAt)
      .sort((a, b) => new Date(a.dueAt) - new Date(b.dueAt))[0]?.dueAt;

    keyboard
      .text(
        courseButtonLabel(course, stats.todo, nearestDue),
        `cf:todo:${course.id}:0`
      )
      .row();
  }

  keyboard.text("🏠 Меню", "menu:home");

  return present(
    ctx,
    "📚 <b>Твои дисциплины</b>\n\nЧисло — сколько ещё не сдано. Выбери дисциплину:",
    keyboard
  );
}

function registerCoursesCommand(bot) {
  bot.command("courses", ctx => showCourses(ctx));

  bot.callbackQuery("menu:courses", async ctx => {
    await answerQuiet(ctx);

    try {
      await showCourses(ctx);
    } catch (error) {
      console.error("Ошибка получения дисциплин:", error);
      await ctx.reply("❌ Не удалось загрузить дисциплины.");
    }
  });
}

module.exports = registerCoursesCommand;
module.exports.showCourses = showCourses;
