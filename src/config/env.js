require("dotenv").config();

const required = [
  "BOT_TOKEN",
  "DATABASE_URL",
  "MOODLE_URL",
  "MOODLE_TOKEN_ENCRYPTION_KEY",
];

for (const key of required) {
  if (!process.env[key]) {
    throw new Error(`Missing environment variable: ${key}`);
  }
}

if (!/^[0-9a-f]{64}$/i.test(process.env.MOODLE_TOKEN_ENCRYPTION_KEY)) {
  throw new Error(
    "MOODLE_TOKEN_ENCRYPTION_KEY must be 64 hex characters"
  );
}

module.exports = {
  botToken: process.env.BOT_TOKEN,
  databaseUrl: process.env.DATABASE_URL,
  moodleUrl: process.env.MOODLE_URL.replace(/\/$/, ""),
  adminIds: (process.env.ADMIN_IDS || "")
    .split(",")
    .map(id => id.trim())
    .filter(Boolean),
};
