const crypto = require("crypto");

const prisma = require("../database/client");
const MoodleClient = require("./client");
const { decryptToken } = require("../utils/token-crypto");
const { plainText, formatDate } = require("../utils/text");
const {
  sanitizeStoredFiles,
  filesSignature,
} = require("../utils/moodle-files");

const COURSE_CONCURRENCY = 2;
const STATUS_CONCURRENCY = 4;

function toDate(timestamp) {
  if (!timestamp || timestamp <= 0) return null;
  return new Date(timestamp * 1000);
}

function shortError(error) {
  const lines = String(error?.message || error)
    .split("\n")
    .map(line => line.trim())
    .filter(Boolean);
  return (lines.pop() || "неизвестная ошибка").slice(0, 200);
}

function isAuthError(error) {
  return /invalid.?token|accessexception|invalidtoken|expired/i.test(
    String(error?.message || error)
  );
}

async function mapLimit(items, limit, callback) {
  const results = [];
  let index = 0;

  async function worker() {
    while (index < items.length) {
      const currentIndex = index++;
      results[currentIndex] = await callback(items[currentIndex]);
    }
  }

  await Promise.all(
    Array.from(
      { length: Math.min(limit, items.length) },
      () => worker()
    )
  );

  return results;
}

function getContentHash(assignment) {
  const content = {
    name: assignment.name,
    intro: assignment.intro,
    duedate: assignment.duedate,
    cutoffdate: assignment.cutoffdate,
    allowsubmissionsfromdate: assignment.allowsubmissionsfromdate,
    introattachments: sanitizeStoredFiles(assignment.introattachments),
  };

  return crypto
    .createHash("sha256")
    .update(JSON.stringify(content))
    .digest("hex");
}

function extractFiles(plugins = []) {
  const files = [];

  for (const plugin of plugins || []) {
    for (const area of plugin.fileareas || []) {
      for (const file of area.files || []) {
        if (file.filename && file.fileurl) {
          files.push(file);
        }
      }
    }
  }

  return sanitizeStoredFiles(files);
}

function normalizeGrade(feedback) {
  const raw = feedback?.grade?.grade ?? feedback?.grade?.graderaw;
  if (raw === null || raw === undefined || raw === "") return null;

  const num = Number(raw);
  if (Number.isNaN(num) || num < 0) return null;

  return String(num);
}

function extractFeedbackText(feedback) {
  if (!feedback) return null;

  const texts = [];

  for (const plugin of feedback.plugins || []) {
    for (const field of plugin.editorfields || []) {
      if (field.text) {
        texts.push(field.text);
      }
    }
  }

  return texts.length ? texts.join("\n\n") : null;
}

function describeAssignmentChanges(previous, next) {
  const changes = [];

  if (previous.name !== next.name) changes.push("название");
  if (plainText(previous.description) !== plainText(next.description)) {
    changes.push("описание");
  }
  if (String(previous.dueAt || "") !== String(next.dueAt || "")) {
    changes.push("дедлайн");
  }
  if (String(previous.openAt || "") !== String(next.openAt || "")) {
    changes.push("дату открытия");
  }
  if (
    filesSignature(previous.introAttachments) !==
    filesSignature(next.introAttachments)
  ) {
    changes.push("материалы преподавателя");
  }

  return changes;
}

async function createNotification(userId, assignmentDb, eventType, value, message) {
  const hash = crypto
    .createHash("sha256")
    .update(JSON.stringify(value))
    .digest("hex")
    .slice(0, 24);

  const eventKey = `${assignmentDb.id}:${eventType}:${hash}`;

  try {
    await prisma.notification.create({
      data: {
        userId,
        eventKey,
        message,
      },
    });

    return true;
  } catch (error) {
    if (error.code === "P2002") return false;
    throw error;
  }
}

async function writeChangeLog(accountId, entityType, entityId, eventType, oldData, newData) {
  await prisma.changeLog.create({
    data: {
      moodleAccountId: accountId,
      entityType,
      entityId: String(entityId),
      eventType,
      oldData: oldData ?? undefined,
      newData: newData ?? undefined,
    },
  });
}

async function saveAssignment(context, assignment) {
  const {
    courseDbId,
    courseName,
    userId,
    accountId,
    initialSync,
  } = context;

  const hash = getContentHash(assignment);
  const introAttachments = sanitizeStoredFiles(assignment.introattachments);

  const data = {
    name: assignment.name,
    description: assignment.intro || null,
    openAt: toDate(assignment.allowsubmissionsfromdate),
    dueAt: toDate(assignment.duedate),
    cutoffAt: toDate(assignment.cutoffdate),
    hasSubmissions: !assignment.nosubmissions,
    moodleCmid: assignment.cmid || null,
    introAttachments,
    lastContentHash: hash,
    lastSyncAt: new Date(),
    isActive: true,
  };

  const existing = await prisma.assignment.findUnique({
    where: {
      courseId_moodleAssignmentId: {
        courseId: courseDbId,
        moodleAssignmentId: assignment.id,
      },
    },
  });

  const saved = await prisma.assignment.upsert({
    where: {
      courseId_moodleAssignmentId: {
        courseId: courseDbId,
        moodleAssignmentId: assignment.id,
      },
    },
    create: {
      courseId: courseDbId,
      moodleAssignmentId: assignment.id,
      ...data,
    },
    update: data,
  });

  if (initialSync) return saved;

  const prefix = `📝 ${saved.name}\n📚 ${courseName}\n\n`;

  if (!existing) {
    await writeChangeLog(
      accountId,
      "assignment",
      saved.id,
      "created",
      null,
      { name: saved.name, dueAt: saved.dueAt }
    );

    await createNotification(
      userId,
      saved,
      "new_assignment",
      { name: saved.name, dueAt: saved.dueAt, hash },
      `🆕 Появилось новое задание!\n${prefix}` +
      `📅 Дедлайн: ${formatDate(saved.dueAt, "срок не указан")}`
    );

    return saved;
  }

  if (existing.lastContentHash && existing.lastContentHash !== hash) {
    const changes = describeAssignmentChanges(existing, saved);
    const changeLabel = changes.length
      ? changes.join(", ")
      : "содержание задания";

    await writeChangeLog(
      accountId,
      "assignment",
      saved.id,
      "updated",
      {
        name: existing.name,
        dueAt: existing.dueAt,
        hash: existing.lastContentHash,
      },
      {
        name: saved.name,
        dueAt: saved.dueAt,
        hash,
        changes,
      }
    );

    await createNotification(
      userId,
      saved,
      "assignment_changed",
      { hash },
      `✏️ Задание изменилось!\n${prefix}` +
      `Что изменилось: ${changeLabel}\n` +
      `📅 Дедлайн: ${formatDate(saved.dueAt, "срок не указан")}`
    );
  }

  return saved;
}

async function syncSubmission(moodle, assignmentDb, moodleUserId, userId, initialSync, accountId) {
  const result = await moodle.call(
    "mod_assign_get_submission_status",
    {
      assignid: assignmentDb.moodleAssignmentId,
      userid: moodleUserId,
    }
  );

  const attempt = result.lastattempt || {};
  const submission = attempt.submission || {};
  const feedback = result.feedback || attempt.feedback || {};

  const status = submission.status || "new";
  const graded = Boolean(attempt.graded);
  const grade = normalizeGrade(feedback);
  const submissionFiles = extractFiles(submission.plugins);
  const feedbackFiles = extractFiles(feedback.plugins);

  const data = {
    moodleSubmissionId: submission.id || null,
    attemptNumber: submission.attemptnumber ?? null,
    status,
    gradingStatus: attempt.gradingstatus || null,
    submittedAt: status === "submitted"
      ? toDate(submission.timemodified || submission.timecreated)
      : null,
    gradedAt: toDate(feedback.gradeddate || feedback.grade?.timemodified),
    grade,
    feedback: extractFeedbackText(feedback),
    graded,
    canSubmit: attempt.cansubmit ?? null,
    submissionFiles,
    feedbackFiles,
    lastSyncAt: new Date(),
  };

  const previous = await prisma.submission.findUnique({
    where: { assignmentId: assignmentDb.id },
  });

  await prisma.submission.upsert({
    where: { assignmentId: assignmentDb.id },
    create: {
      assignmentId: assignmentDb.id,
      ...data,
    },
    update: data,
  });

  if (!previous || initialSync) return data;

  const wasGradedBefore =
    previous.graded || previous.gradingStatus === "graded";
  if (wasGradedBefore && previous.gradedAt === null && data.gradedAt) {
    return data;
  }

  const taskTitle = assignmentDb.name;
  const courseTitle = assignmentDb.course.name;
  const prefix = `📝 ${taskTitle}\n📚 ${courseTitle}\n\n`;

  if (previous.status !== "submitted" && status === "submitted") {
    await writeChangeLog(
      accountId,
      "submission",
      assignmentDb.id,
      "submitted",
      { status: previous.status },
      { status, submittedAt: data.submittedAt }
    );

    await createNotification(
      userId,
      assignmentDb,
      "submitted",
      {
        attemptNumber: data.attemptNumber,
        submittedAt: data.submittedAt,
      },
      `📨 Работа отправлена!\n${prefix}Статус: отправлено.`
    );
  }

  const isNowGraded =
    graded || data.gradingStatus === "graded";

  const wasGraded =
    previous.graded || previous.gradingStatus === "graded";

  if (!wasGraded && isNowGraded) {
    await writeChangeLog(
      accountId,
      "submission",
      assignmentDb.id,
      "graded",
      { grade: previous.grade },
      { grade: data.grade, gradedAt: data.gradedAt }
    );

    await createNotification(
      userId,
      assignmentDb,
      "graded",
      {
        attemptNumber: data.attemptNumber,
        grade: data.grade,
        gradedAt: data.gradedAt,
      },
      `✅ Работа проверена!\n${prefix}` +
      (grade !== null ? `Оценка: ${grade}` : "Преподаватель проверил работу.")
    );
  } else if (
    previous.grade !== null &&
    data.grade !== null &&
    Number(previous.grade) !== Number(data.grade)
  ) {
    await writeChangeLog(
      accountId,
      "submission",
      assignmentDb.id,
      "grade_changed",
      { grade: previous.grade },
      { grade: data.grade }
    );

    await createNotification(
      userId,
      assignmentDb,
      "grade_changed",
      {
        attemptNumber: data.attemptNumber,
        grade: data.grade,
      },
      `📊 Изменилась оценка!\n${prefix}` +
      `Новая оценка: ${data.grade}`
    );
  }

  const previousFeedback = plainText(previous.feedback);
  const nextFeedback = plainText(data.feedback);

  if (nextFeedback && nextFeedback !== previousFeedback) {
    await writeChangeLog(
      accountId,
      "submission",
      assignmentDb.id,
      "feedback",
      { feedback: previous.feedback },
      { feedback: data.feedback }
    );

    await createNotification(
      userId,
      assignmentDb,
      "feedback",
      { attemptNumber: data.attemptNumber, feedback: nextFeedback },
      `💬 Новый комментарий преподавателя!\n${prefix}${nextFeedback.slice(0, 3000)}`
    );
  }

  if (
    filesSignature(previous.feedbackFiles) !== filesSignature(data.feedbackFiles) &&
    data.feedbackFiles.length
  ) {
    await createNotification(
      userId,
      assignmentDb,
      "feedback_files",
      { signature: filesSignature(data.feedbackFiles) },
      `📎 Преподаватель добавил файлы к заданию!\n${prefix}` +
      data.feedbackFiles
        .map(file => `• ${file.filename}`)
        .join("\n")
    );
  }

  return data;
}

async function getChangedAssignments(moodle, course, since) {
  const updates = await moodle.call(
    "core_course_get_updates_since",
    {
      courseid: course.id,
      since,
    }
  );

  const changedModules = updates.instances || [];

  if (!changedModules.length) {
    return [];
  }

  const sections = await moodle.call(
    "core_course_get_contents",
    {
      courseid: course.id,
    }
  );

  const moduleMap = new Map();

  for (const section of sections || []) {
    for (const module of section.modules || []) {
      if (module.modname === "assign") {
        moduleMap.set(module.id, module.instance);
      }
    }
  }

  return changedModules
    .map(item => moduleMap.get(item.id))
    .filter(Boolean);
}

async function syncAccount(accountId) {
  const account = await prisma.moodleAccount.findUnique({
    where: { id: accountId },
    include: { user: true },
  });

  if (!account || account.status !== "ACTIVE") {
    throw new Error("Аккаунт Moodle не найден или отключён");
  }

  let token;

  try {
    token = decryptToken({
      encryptedToken: account.encryptedToken,
      tokenIv: account.tokenIv,
      tokenTag: account.tokenTag,
    });
  } catch (error) {
    await prisma.moodleAccount.update({
      where: { id: account.id },
      data: { status: "ERROR" },
    });
    throw new Error("Не удалось расшифровать токен Moodle");
  }

  const moodle = new MoodleClient(token);

  let courses;

  try {
    courses = await moodle.getCourses();
  } catch (error) {
    if (isAuthError(error)) {
      await prisma.moodleAccount.update({
        where: { id: account.id },
        data: { status: "ERROR" },
      });
    }
    throw error;
  }

  const initialSync = !account.lastSyncAt;
  const since = initialSync
    ? 0
    : Math.floor(account.lastSyncAt.getTime() / 1000);

  let assignmentsSaved = 0;
  let statusesUpdated = 0;
  const errors = [];

  const courseRecords = [];

  for (const course of courses) {
    const savedCourse = await prisma.course.upsert({
      where: {
        moodleAccountId_moodleCourseId: {
          moodleAccountId: account.id,
          moodleCourseId: course.id,
        },
      },
      create: {
        moodleAccountId: account.id,
        moodleCourseId: course.id,
        name: course.fullname,
        visible: Boolean(course.visible),
        lastSyncAt: new Date(),
      },
      update: {
        name: course.fullname,
        visible: Boolean(course.visible),
        lastSyncAt: new Date(),
      },
    });

    courseRecords.push({
      moodle: course,
      database: savedCourse,
    });
  }

  const coursesToSync = await mapLimit(
    courseRecords,
    COURSE_CONCURRENCY,
    async item => {
      if (initialSync) return item;

      try {
        const changedIds = await getChangedAssignments(
          moodle,
          item.moodle,
          since
        );

        if (!changedIds.length) return null;

        return {
          ...item,
          changedIds: new Set(changedIds),
        };
      } catch (error) {
        errors.push(
          `Проверка курса ${item.moodle.fullname}: ${shortError(error)}`
        );
        return null;
      }
    }
  );

  const activeCourses = coursesToSync.filter(Boolean);

  const assignmentGroups = await mapLimit(
    activeCourses,
    COURSE_CONCURRENCY,
    async item => {
      try {
        const result = await moodle.getAssignments([
          item.moodle.id,
        ]);

        const courseData = (result.courses || []).find(
          course => course.id === item.moodle.id
        );

        if (!courseData) return [];

        let assignments = courseData.assignments || [];

        if (!initialSync && item.changedIds) {
          assignments = assignments.filter(assignment =>
            item.changedIds.has(assignment.id)
          );
        }

        return assignments.map(assignment => ({
          assignment,
          course: item.database,
        }));
      } catch (error) {
        errors.push(
          `Задания курса ${item.moodle.fullname}: ${shortError(error)}`
        );
        return [];
      }
    }
  );

  const assignmentItems = assignmentGroups.flat();

  await mapLimit(
    assignmentItems,
    COURSE_CONCURRENCY,
    async item => {
      try {
        await saveAssignment(
          {
            courseDbId: item.course.id,
            courseName: item.course.name,
            userId: account.userId,
            accountId: account.id,
            initialSync,
          },
          item.assignment
        );

        assignmentsSaved++;
      } catch (error) {
        errors.push(
          `Сохранение задания ${item.assignment.id}: ${shortError(error)}`
        );
      }
    }
  );

  const assignmentsToCheck = await prisma.assignment.findMany({
    where: {
      isActive: true,
      hasSubmissions: true,
      course: {
        moodleAccountId: account.id,
      },
    },
    include: {
      course: true,
    },
  });

  await mapLimit(
    assignmentsToCheck,
    STATUS_CONCURRENCY,
    async assignment => {
      try {
        await syncSubmission(
          moodle,
          assignment,
          account.moodleUserId,
          account.userId,
          initialSync,
          account.id
        );

        statusesUpdated++;
      } catch (error) {
        errors.push(
          `Статус задания ${assignment.moodleAssignmentId}: ${shortError(error)}`
        );
      }
    }
  );

  await prisma.moodleAccount.update({
    where: { id: account.id },
    data: { lastSyncAt: new Date() },
  });

  return {
    courses: courses.length,
    assignmentsSaved,
    statusesUpdated,
    errors,
    initialSync,
  };
}

async function syncAllAccounts() {
  const accounts = await prisma.moodleAccount.findMany({
    where: { status: "ACTIVE" },
  });

  const results = [];

  for (const account of accounts) {
    try {
      const result = await syncAccount(account.id);

      results.push({
        accountId: account.id,
        ...result,
      });
    } catch (error) {
      results.push({
        accountId: account.id,
        error: error.message,
      });
    }
  }

  return results;
}

module.exports = {
  syncAccount,
  syncAllAccounts,
};
