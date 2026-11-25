const axios = require("axios");
const { InputFile } = require("grammy");

const env = require("../config/env");
const { decryptToken } = require("../utils/token-crypto");
const { escapeHtml } = require("../utils/text");

function allowedHost() {
  try {
    return new URL(env.moodleUrl).hostname;
  } catch {
    return "sdo.uspu.ru";
  }
}

async function sendMoodleFiles(ctx, assignment, files, label) {
  if (!Array.isArray(files) || !files.length) return;

  const account = assignment.course.moodleAccount;

  if (!account || account.status !== "ACTIVE") {
    await ctx.reply("⚠️ Не удалось получить доступ к файлам Moodle.");
    return;
  }

  const token = decryptToken({
    encryptedToken: account.encryptedToken,
    tokenIv: account.tokenIv,
    tokenTag: account.tokenTag,
  });

  const host = allowedHost();

  for (const file of files) {
    if (!file?.fileurl || !file?.filename) continue;

    try {
      const url = new URL(file.fileurl);
      if (url.hostname !== host) {
        throw new Error("Недопустимый адрес файла Moodle");
      }
      url.searchParams.set("token", token);

      const response = await axios.get(url.toString(), {
        responseType: "arraybuffer",
        timeout: 60000,
        maxContentLength: 45 * 1024 * 1024,
        maxBodyLength: 45 * 1024 * 1024,
      });

      const caption = [
        `📎 <b>${escapeHtml(label)}</b>`,
        `📝 ${escapeHtml(assignment.name)}`,
        `📚 ${escapeHtml(assignment.course.name)}`,
        `📄 ${escapeHtml(file.filename)}`,
      ].join("\n").slice(0, 1000);

      await ctx.replyWithDocument(
        new InputFile(Buffer.from(response.data), file.filename),
        {
          caption,
          parse_mode: "HTML",
        }
      );
    } catch (error) {
      console.error(
        `Ошибка скачивания файла "${file.filename}":`,
        error.response?.status || error.message
      );

      await ctx.reply(
        `⚠️ Не удалось загрузить файл: ${file.filename}`
      );
    }
  }
}

module.exports = {
  sendMoodleFiles,
};
