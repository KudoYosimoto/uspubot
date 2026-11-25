const prisma = require("../database/client");

async function getActiveAccount(telegramId) {
  return prisma.moodleAccount.findFirst({
    where: {
      user: { telegramId },
      status: "ACTIVE",
    },
    include: { user: true },
  });
}

async function getUserCourses(telegramId) {
  return prisma.course.findMany({
    where: {
      moodleAccount: {
        user: { telegramId },
        status: "ACTIVE",
      },
    },
    include: {
      assignments: {
        where: {
          isActive: true,
          hasSubmissions: true,
        },
        include: { submission: true },
      },
    },
    orderBy: { name: "asc" },
  });
}

async function getUserAssignments(telegramId) {
  const courses = await getUserCourses(telegramId);
  return courses.flatMap(course =>
    course.assignments.map(assignment => ({
      ...assignment,
      course,
    }))
  );
}

module.exports = {
  getActiveAccount,
  getUserCourses,
  getUserAssignments,
};
