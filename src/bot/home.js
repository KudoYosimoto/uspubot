const { InlineKeyboard } = require("grammy");

const {
  escapeHtml,
  formatDate,
  formatDueRelative,
} = require("../utils/text");
const { collectStats } = require("./assignment-state");
const { getActiveAccount, getUserAssignments } = require("./data");
const {
  present,
  ensureReplyKeyboard,
  homeInline,
} = require("./ui");

async function showHome(ctx) {
  const telegramId = BigInt(ctx.from.id);
  const account = await getActiveAccount(telegramId);
  const assignments = account ? await getUserAssignments(telegramId) : [];
  const stats = collectStats(assignments);
  const name = ctx.from.first_name || "друг";

  let text =
    `👋 Привет, ${escapeHtml(name)}\n\n`;

  if (!account) {
    text +=
      "Подключи аккаунт Moodle — после этого здесь появятся дедлайны, оценки и задания.";
  } else {
    const nearest = stats.nearest;
    text +=
      `✅ Moodle подключён` +
      (account.moodleUsername ? ` · ${escapeHtml(account.moodleUsername)}` : "") +
      "\n";
    text += `🔄 Обновлено: ${formatDate(account.lastSyncAt, "ещё не было")}\n\n`;

    if (nearest) {
      text +=
        `📌 <b>Ближайший дедлайн</b>\n` +
        `${escapeHtml(nearest.name)}\n` +
        `${escapeHtml(nearest.course.name)}\n` +
        `${formatDueRelative(nearest.dueAt)}\n\n`;
    } else {
      text += "📌 Ближайших дедлайнов нет.\n\n";
    }

    text +=
      `Не сдано: <b>${stats.todo}</b>\n` +
      `Скоро: <b>${stats.soon}</b>\n` +
      `Просрочено: <b>${stats.late}</b>\n` +
      `На проверке: <b>${stats.waiting}</b>\n` +
      `С оценкой: <b>${stats.graded}</b>`;
  }

  if (!ctx.callbackQuery) {
    await ensureReplyKeyboard(ctx);
  }

  await present(ctx, text, homeInline(account, stats));
}

async function showSettings(ctx) {
  const telegramId = BigInt(ctx.from.id);
  const account = await getActiveAccount(telegramId);

  const keyboard = new InlineKeyboard();

  if (!account) {
    keyboard
      .text("🔗 Подключить Moodle", "connect:start")
      .row()
      .text("🏠 Меню", "menu:home");

    return present(
      ctx,
      "⚙️ <b>Настройки</b>\n\nАккаунт Moodle не подключён.",
      keyboard
    );
  }

  keyboard
    .text("🔄 Обновить данные", "menu:sync")
    .row()
    .text("🔌 Отключить Moodle", "settings:disconnect")
    .row()
    .text("🏠 Меню", "menu:home");

  const text =
    `⚙️ <b>Настройки</b>\n\n` +
    `Аккаунт: ${escapeHtml(account.moodleUsername || "Moodle")}\n` +
    `ID: ${account.moodleUserId}\n` +
    `Статус: активен\n` +
    `Последняя синхронизация: ${formatDate(account.lastSyncAt, "ещё не было")}`;

  return present(ctx, text, keyboard);
}

async function showDisconnectConfirm(ctx) {
  const keyboard = new InlineKeyboard()
    .text("Да, отключить", "disconnect:yes")
    .text("Отмена", "menu:settings");

  return present(
    ctx,
    "🔌 Отключить Moodle?\n\nСинхронизация остановится. Данные в боте сохранятся, подключить можно снова.",
    keyboard
  );
}

module.exports = {
  showHome,
  showSettings,
  showDisconnectConfirm,
};
