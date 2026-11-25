const SOON_MS = 3 * 24 * 60 * 60 * 1000;

function isExpired(dueAt) {
  return Boolean(dueAt && new Date(dueAt).getTime() < Date.now());
}

function isSoon(dueAt) {
  if (!dueAt) return false;
  const remaining = new Date(dueAt).getTime() - Date.now();
  return remaining > 0 && remaining <= SOON_MS;
}

function isSubmitted(submission) {
  if (!submission) return false;

  return (
    submission.status === "submitted" ||
    submission.graded === true ||
    submission.gradingStatus === "graded"
  );
}

function isGraded(submission) {
  if (!submission) return false;
  return submission.graded === true || submission.gradingStatus === "graded";
}

function matchesFilter(assignment, filter) {
  const submission = assignment.submission;

  switch (filter) {
    case "soon":
      return !isSubmitted(submission) && isSoon(assignment.dueAt);
    case "late":
      return !isSubmitted(submission) && isExpired(assignment.dueAt);
    case "todo":
      return !isSubmitted(submission);
    case "done":
      return isGraded(submission) || isSubmitted(submission);
    case "all":
    default:
      return true;
  }
}

function sortAssignments(assignments) {
  return [...assignments].sort((a, b) => {
    if (!a.dueAt && !b.dueAt) return a.name.localeCompare(b.name, "ru");
    if (!a.dueAt) return 1;
    if (!b.dueAt) return -1;
    return new Date(a.dueAt) - new Date(b.dueAt);
  });
}

function collectStats(assignments) {
  let todo = 0;
  let soon = 0;
  let late = 0;
  let waiting = 0;
  let graded = 0;
  let nearest = null;

  for (const assignment of assignments) {
    const submission = assignment.submission;

    if (isGraded(submission)) {
      graded++;
    } else if (isSubmitted(submission)) {
      waiting++;
    }

    if (!isSubmitted(submission)) {
      todo++;
      if (isExpired(assignment.dueAt)) late++;
      else if (isSoon(assignment.dueAt)) soon++;

      if (assignment.dueAt && !isExpired(assignment.dueAt)) {
        if (!nearest || new Date(assignment.dueAt) < new Date(nearest.dueAt)) {
          nearest = assignment;
        }
      }
    }
  }

  return { todo, soon, late, waiting, graded, nearest, total: assignments.length };
}

module.exports = {
  isExpired,
  isSoon,
  isSubmitted,
  isGraded,
  matchesFilter,
  sortAssignments,
  collectStats,
};
