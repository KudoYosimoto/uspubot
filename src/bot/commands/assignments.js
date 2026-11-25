const { InlineKeyboard } = require("grammy");

const prisma = require("../../database/client");
const env = require("../../config/env");
const { sendMoodleFiles } = require("../files");
const {
  escapeHtml,
  plainText,
  formatDate,
} = require("../../utils/text");
const {
  matchesFilter,
  sortAssignments,
} = require("../assignment-state");
const { getUserCourses, getUserAssignments } = require("../data");
const {
  present,
  rememberList,
  lastList,
  answerQuiet,
  assignmentButtonLabel,
  filterKeyboard,
  paginate,
  addPager,
} = require("../ui");

const FILTER_TITLES = {
  all: "Все задания",
  soon: "Скоро срок",
  late: "Просроченные",
  todo: "Не сданные",
  done: "Сданные и проверенные",
};

function asFileList(value) {
  if (Array.isArray(value)) return value;
  if (value && typeof value === "object") return Object.values(value);
  return [];
}

function moodleAssignmentUrl(assignment) {
  if (assignment.moodleCmid) {
    return `${env.moodleUrl}/mod/assign/view.php?id=${assignment.moodleCmid}`;
  }

  return `${env.moodleUrl}/course/view.php?id=${assignment.course.moodleCourseId}`;
}

function getDeadlineStatus(dueAt) {
  if (!dueAt) return "📝 Срок не указан";

  const remaining = new Date(dueAt).getTime() - Date.now();

  if (remaining < 0) return "🔴 Срок истёк";
  if (remaining < 86400000) return "⚠️ Скоро дедлайн";
  if (remaining < 3 * 86400000) return "⚠️ Дедлайн на этой неделе";

  return "🟢 Время есть";
}

function getSubmissionStatus(submission) {
  if (!submission) return "⚪ Работа ещё не начата";

  const statuses = {
    new: "⚪ Работа ещё не начата",
    draft: "📝 Работа сохранена как черновик",
    submitted: "📨 Работа отправлена",
    reopened: "🔄 Работа возвращена на доработку",
  };

  return statuses[submission.status] ||
    `📌 Статус: ${submission.status || "неизвестен"}`;
}

function getGradingStatus(submission) {
  if (!submission) return "⏳ Ожидает отправки";

  if (submission.graded || submission.gradingStatus === "graded") {
    return "✅ Проверена преподавателем";
  }

  if (submission.status === "submitted") {
    return "⏳ Ожидает проверки преподавателем";
  }

  return "— Пока не проверялась";
}

function listCallback(filter, page, courseId) {
  if (courseId) return `cf:${filter}:${courseId}:${page}`;
  return `f:${filter}:${page}`;
}

async function showAssignmentList(ctx, options = {}) {
  const filter = options.filter || "todo";
  const page = options.page || 0;
  const courseId = options.courseId || null;
  const telegramId = BigInt(ctx.from.id);

  const courses = await getUserCourses(telegramId);
  if (!courses.length) {
    const keyboard = new InlineKeyboard()
      .text("🔗 Подключить Moodle", "connect:start")
      .row()
      .text("🏠 Меню", "menu:home");

    return present(
      ctx,
      "📝 Задания появятся после подключения Moodle.",
      keyboard
    );
  }

  let source;
  let title;

  if (courseId) {
    const course = courses.find(item => item.id === courseId);
    if (!course) {
      return present(ctx, "❌ Дисциплина не найдена.", new InlineKeyboard()
        .text("🏠 Меню", "menu:home"));
    }
    source = course.assignments.map(assignment => ({
      ...assignment,
      course,
    }));
    title = course.name;
  } else {
    source = await getUserAssignments(telegramId);
    title = FILTER_TITLES[filter] || "Задания";
  }

  const assignments = sortAssignments(
    source.filter(item => matchesFilter(item, filter))
  );

  const { slice, current, totalPages } = paginate(assignments, page);
  const listKey = listCallback(filter, current, courseId);
  rememberList(ctx, listKey);

  const keyboard = filterKeyboard(filter, (nextFilter) =>
    listCallback(nextFilter, 0, courseId)
  );

  for (const assignment of slice) {
    keyboard
      .text(assignmentButtonLabel(assignment), `a:${assignment.id}`)
      .row();
  }

  addPager(keyboard, current, totalPages, nextPage =>
    listCallback(filter, nextPage, courseId)
  );

  if (courseId) {
    keyboard.text("◀️ К дисциплинам", "menu:courses").row();
  }

  keyboard.text("🏠 Меню", "menu:home");

  const emptyText = courseId
    ? `В этой дисциплине нет заданий в фильтре «${FILTER_TITLES[filter]}».`
    : `Нет заданий в фильтре «${FILTER_TITLES[filter]}».`;

  const text = assignments.length
    ? `📝 <b>${escapeHtml(title)}</b>\n\nНайдено: ${assignments.length}\nСтраница ${current + 1} из ${totalPages}`
    : `📝 <b>${escapeHtml(title)}</b>\n\n${emptyText}`;

  return present(ctx, text, keyboard);
}

function showAssignments(ctx, options = {}) {
  return showAssignmentList(ctx, {
    filter: "todo",
    page: 0,
    courseId: options.courseId || null,
  });
}

function showSubmittedAssignments(ctx) {
  return showAssignmentList(ctx, { filter: "done", page: 0 });
}

async function loadOwnedAssignment(telegramId, assignmentId) {
  return prisma.assignment.findFirst({
    where: {
      id: assignmentId,
      course: {
        moodleAccount: {
          user: { telegramId },
          status: "ACTIVE",
        },
      },
    },
    include: {
      submission: true,
      course: {
        include: {
          moodleAccount: true,
        },
      },
    },
  });
}

async function showAssignment(ctx, assignmentId) {
  const telegramId = BigInt(ctx.from.id);
  const assignment = await loadOwnedAssignment(telegramId, assignmentId);

  if (!assignment) {
    return present(ctx, "❌ Задание не найдено.", new InlineKeyboard()
      .text("🏠 Меню", "menu:home"));
  }

  const submission = assignment.submission;
  const attachments = asFileList(assignment.introAttachments);
  const submissionFiles = asFileList(submission?.submissionFiles);
  const feedbackFiles = asFileList(submission?.feedbackFiles);
  const grade = submission?.grade;
  const feedback = plainText(submission?.feedback);
  const url = moodleAssignmentUrl(assignment);

  const text =
    `📝 <b>${escapeHtml(assignment.name)}</b>\n\n` +
    `📚 Дисциплина: ${escapeHtml(assignment.course.name)}\n` +
    `${getDeadlineStatus(assignment.dueAt)}\n` +
    `📅 Дедлайн: ${formatDate(assignment.dueAt, "срок не указан")}\n\n` +
    `📌 <b>Выполнение</b>\n` +
    `${getSubmissionStatus(submission)}\n` +
    `📅 Отправлено: ${formatDate(submission?.submittedAt, "ещё не отправлено")}\n\n` +
    `👩‍🏫 <b>Проверка преподавателя</b>\n` +
    `${getGradingStatus(submission)}\n` +
    `⭐ Оценка: ${grade ?? "Пока нет"}\n\n` +
    `📖 <b>Описание</b>\n` +
    `${escapeHtml(plainText(assignment.description) || "Описание отсутствует.")}` +
    (feedback
      ? `\n\n💬 <b>Комментарий преподавателя</b>\n${escapeHtml(feedback)}`
      : "\n\n💬 Комментариев пока нет.") +
    (attachments.length
      ? `\n\n📎 Материалы задания: ${attachments.length}`
      : "") +
    (submissionFiles.length
      ? `\n📤 Файлы твоей работы: ${submissionFiles.length}`
      : "") +
    (feedbackFiles.length
      ? `\n📥 Файлы преподавателя: ${feedbackFiles.length}`
      : "");

  const keyboard = new InlineKeyboard();

  if (attachments.length) {
    keyboard.text(`📎 Материалы (${attachments.length})`, `files:intro:${assignment.id}`).row();
  }
  if (submissionFiles.length) {
    keyboard.text(`📤 Моя работа (${submissionFiles.length})`, `files:sub:${assignment.id}`);
  }
  if (feedbackFiles.length) {
    keyboard.text(`📥 От преподавателя (${feedbackFiles.length})`, `files:fb:${assignment.id}`);
  }
  if (submissionFiles.length || feedbackFiles.length) {
    keyboard.row();
  }

  keyboard.url("🌐 Открыть в Moodle", url).row();
  keyboard
    .text("◀️ Назад", lastList(ctx, "f:todo:0"))
    .text("🏠 Меню", "menu:home");

  return present(ctx, text, keyboard);
}

async function sendAssignmentFiles(ctx, assignmentId, kind) {
  const telegramId = BigInt(ctx.from.id);
  const assignment = await loadOwnedAssignment(telegramId, assignmentId);

  if (!assignment) {
    await answerQuiet(ctx, "Задание не найдено");
    return;
  }

  const files = {
    intro: asFileList(assignment.introAttachments),
    sub: asFileList(assignment.submission?.submissionFiles),
    fb: asFileList(assignment.submission?.feedbackFiles),
  }[kind] || [];

  const labels = {
    intro: "Материал к заданию",
    sub: "Файл твоей работы",
    fb: "Материал от преподавателя",
  };

  if (!files.length) {
    await answerQuiet(ctx, "Файлов нет");
    return;
  }

  await answerQuiet(ctx, "Загружаю файлы…");
  await sendMoodleFiles(ctx, assignment, files, labels[kind]);
}

function registerAssignmentsCommand(bot) {
  bot.command("assignments", ctx => showAssignmentList(ctx, { filter: "todo" }));

  bot.callbackQuery("menu:assignments", async ctx => {
    await answerQuiet(ctx);
    await showAssignmentList(ctx, { filter: "todo" });
  });

  bot.callbackQuery("menu:history", async ctx => {
    await answerQuiet(ctx);
    await showAssignmentList(ctx, { filter: "done" });
  });

  bot.callbackQuery(/^f:(all|soon|late|todo|done):(\d+)$/, async ctx => {
    await answerQuiet(ctx);
    await showAssignmentList(ctx, {
      filter: ctx.match[1],
      page: Number(ctx.match[2]),
    });
  });

  bot.callbackQuery(/^cf:(all|soon|late|todo|done):([^:]+):(\d+)$/, async ctx => {
    await answerQuiet(ctx);
    await showAssignmentList(ctx, {
      filter: ctx.match[1],
      courseId: ctx.match[2],
      page: Number(ctx.match[3]),
    });
  });

  bot.callbackQuery(/^course:open:(.+)$/, async ctx => {
    await answerQuiet(ctx);
    await showAssignmentList(ctx, {
      courseId: ctx.match[1],
      filter: "todo",
    });
  });

  bot.callbackQuery(/^a:(.+)$/, async ctx => {
    await answerQuiet(ctx);
    await showAssignment(ctx, ctx.match[1]);
  });

  bot.callbackQuery(/^assignment:view:(.+)$/, async ctx => {
    await answerQuiet(ctx);
    await showAssignment(ctx, ctx.match[1]);
  });

  bot.callbackQuery(/^history:open:(.+)$/, async ctx => {
    await answerQuiet(ctx);
    await showAssignment(ctx, ctx.match[1]);
  });

  bot.callbackQuery(/^files:(intro|sub|fb):(.+)$/, async ctx => {
    try {
      await sendAssignmentFiles(ctx, ctx.match[2], ctx.match[1]);
    } catch (error) {
      console.error("Ошибка загрузки файлов:", error);
      await ctx.reply("❌ Не удалось загрузить файлы.");
    }
  });
}

module.exports = registerAssignmentsCommand;
module.exports.showAssignments = showAssignments;
module.exports.showSubmittedAssignments = showSubmittedAssignments;
module.exports.showAssignmentList = showAssignmentList;
