const { InlineKeyboard, Keyboard } = require("grammy");

const { truncate, formatDay } = require("../utils/text");
const {
  isExpired,
  isSoon,
  isSubmitted,
  isGraded,
} = require("./assignment-state");

const PAGE_SIZE = 8;
const lastUiMessage = new Map();
const lastListCallback = new Map();
const replyKeyboardReady = new Set();

const REPLY_BUTTONS = {
  courses: "📚 Дисциплины",
  assignments: "📝 Задания",
  history: "📁 Сданные",
  home: "🏠 Меню",
};

const FILTERS = [
  { id: "todo", label: "Не сдано" },
  { id: "soon", label: "Скоро" },
  { id: "late", label: "Просрочено" },
  { id: "done", label: "Сданные" },
  { id: "all", label: "Все" },
];

function mainReplyKeyboard() {
  return new Keyboard()
    .text(REPLY_BUTTONS.courses)
    .text(REPLY_BUTTONS.assignments)
    .row()
    .text(REPLY_BUTTONS.history)
    .text(REPLY_BUTTONS.home)
    .resized()
    .persistent();
}

function rememberMessage(ctx, message) {
  if (!ctx.from || !message) return;
  lastUiMessage.set(String(ctx.from.id), {
    chatId: message.chat.id,
    messageId: message.message_id,
  });
}

function rememberList(ctx, callbackData) {
  if (!ctx.from || !callbackData) return;
  lastListCallback.set(String(ctx.from.id), callbackData);
}

function lastList(ctx, fallback = "menu:home") {
  return lastListCallback.get(String(ctx.from.id)) || fallback;
}

async function answerQuiet(ctx, text) {
  try {
    await ctx.answerCallbackQuery(text ? { text } : {});
  } catch {
    // устаревший callback
  }
}

async function present(ctx, text, keyboard) {
  const body = truncate(text, 3900);
  const extra = {
    parse_mode: "HTML",
    reply_markup: keyboard,
    link_preview_options: { is_disabled: true },
  };

  if (ctx.callbackQuery?.message) {
    try {
      await ctx.editMessageText(body, extra);
      rememberMessage(ctx, ctx.callbackQuery.message);
      return;
    } catch (error) {
      if (/message is not modified/i.test(error.message)) return;
    }
  }

  const prev = ctx.from && lastUiMessage.get(String(ctx.from.id));
  if (prev) {
    try {
      await ctx.api.editMessageText(prev.chatId, prev.messageId, body, extra);
      return;
    } catch (error) {
      if (/message is not modified/i.test(error.message)) return;
    }
  }

  const sent = await ctx.reply(body, extra);
  rememberMessage(ctx, sent);
}

async function ensureReplyKeyboard(ctx) {
  if (!ctx.from) return;
  const key = String(ctx.from.id);
  if (replyKeyboardReady.has(key) && !ctx.message?.text?.startsWith("/start")) {
    return;
  }

  await ctx.reply("Команды закреплены внизу экрана.", {
    reply_markup: mainReplyKeyboard(),
  });
  replyKeyboardReady.add(key);
}

async function forgetReplyKeyboard(ctx) {
  if (ctx.from) replyKeyboardReady.delete(String(ctx.from.id));
}

function fitButton(text, max = 64) {
  const value = String(text).replace(/\s+/g, " ").trim();
  if (value.length <= max) return value;
  return `${value.slice(0, max - 1)}…`;
}

function assignmentButtonLabel(assignment) {
  const due = formatDay(assignment.dueAt);
  let status = "не сдано";

  if (isGraded(assignment.submission)) {
    status = assignment.submission.grade != null
      ? String(assignment.submission.grade)
      : "проверено";
  } else if (isSubmitted(assignment.submission)) {
    status = "сдано";
  } else if (isExpired(assignment.dueAt)) {
    status = "просрочено";
  } else if (isSoon(assignment.dueAt)) {
    status = "скоро";
  }

  return fitButton(`${assignment.name} · ${due} · ${status}`);
}

function courseButtonLabel(course, pendingCount, nearestDue) {
  const due = nearestDue ? ` · до ${formatDay(nearestDue)}` : "";
  return fitButton(`${course.name} · ${pendingCount}${due}`);
}

function filterKeyboard(current, makeCallback) {
  const keyboard = new InlineKeyboard();

  FILTERS.forEach((filter, index) => {
    const mark = filter.id === current ? "• " : "";
    keyboard.text(`${mark}${filter.label}`, makeCallback(filter.id, 0));
    if (index % 3 === 2) keyboard.row();
  });

  if (FILTERS.length % 3 !== 0) keyboard.row();
  return keyboard;
}

function paginate(items, page, size = PAGE_SIZE) {
  const totalPages = Math.max(1, Math.ceil(items.length / size));
  const current = Math.min(Math.max(0, page), totalPages - 1);
  const slice = items.slice(current * size, current * size + size);
  return { slice, current, totalPages };
}

function addPager(keyboard, current, totalPages, makeCallback) {
  if (totalPages <= 1) return keyboard;

  if (current > 0) {
    keyboard.text("⬅️", makeCallback(current - 1));
  }

  keyboard.text(`${current + 1}/${totalPages}`, "noop");

  if (current < totalPages - 1) {
    keyboard.text("➡️", makeCallback(current + 1));
  }

  return keyboard.row();
}

function homeInline(account, stats) {
  const keyboard = new InlineKeyboard();

  if (!account) {
    return keyboard
      .text("🔗 Подключить Moodle", "connect:start")
      .row()
      .text("❓ Справка", "menu:help");
  }

  return keyboard
    .text(`📝 Не сдано (${stats.todo})`, "f:todo:0")
    .row()
    .text(`⚠️ Скоро (${stats.soon})`, "f:soon:0")
    .text(`🔴 Просрочено (${stats.late})`, "f:late:0")
    .row()
    .text("📚 Дисциплины", "menu:courses")
    .text("📁 Сданные", "menu:history")
    .row()
    .text("🔔 Уведомления", "menu:notifications")
    .text("⚙️ Настройки", "menu:settings");
}

module.exports = {
  PAGE_SIZE,
  REPLY_BUTTONS,
  FILTERS,
  mainReplyKeyboard,
  rememberMessage,
  rememberList,
  lastList,
  answerQuiet,
  present,
  ensureReplyKeyboard,
  forgetReplyKeyboard,
  fitButton,
  assignmentButtonLabel,
  courseButtonLabel,
  filterKeyboard,
  paginate,
  addPager,
  homeInline,
};
