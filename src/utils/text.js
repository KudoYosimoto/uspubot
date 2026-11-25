function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, char => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[char]);
}

function plainText(value) {
  return String(value ?? "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/p>|<\/div>|<\/li>/gi, "\n")
    .replace(/<[^>]*>/g, "")
    .replace(/&nbsp;|&#160;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_, code) =>
      String.fromCodePoint(Number(code))
    )
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function truncate(text, max = 3900) {
  const value = String(text ?? "");
  if (value.length <= max) return value;
  return `${value.slice(0, max - 20)}\n\n… (текст обрезан)`;
}

function formatDate(date, empty = "не указано") {
  if (!date) return empty;

  return new Date(date).toLocaleString("ru-RU", {
    dateStyle: "short",
    timeStyle: "short",
  });
}

function formatDay(date) {
  if (!date) return "без срока";

  return new Date(date).toLocaleDateString("ru-RU", {
    day: "2-digit",
    month: "2-digit",
  });
}

function formatDueRelative(date, empty = "срок не указан") {
  if (!date) return empty;

  const due = new Date(date);
  const diff = due.getTime() - Date.now();
  const time = due.toLocaleString("ru-RU", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });

  if (diff < 0) return `был ${time}`;
  if (diff < 86400000) {
    const clock = due.toLocaleTimeString("ru-RU", {
      hour: "2-digit",
      minute: "2-digit",
    });
    return `сегодня, ${clock}`;
  }
  if (diff < 2 * 86400000) return `завтра, ${time}`;
  return time;
}

module.exports = {
  escapeHtml,
  plainText,
  truncate,
  formatDate,
  formatDay,
  formatDueRelative,
};
