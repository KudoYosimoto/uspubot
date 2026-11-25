const { execSync } = require("child_process");

if (!process.env.__USPUBOT_PRISMA_READY) {
  console.log("Готовлю Prisma...");

  execSync("npx prisma generate", {
    stdio: "inherit",
    env: process.env,
  });

  execSync("npx prisma db push", {
    stdio: "inherit",
    env: process.env,
  });

  process.env.__USPUBOT_PRISMA_READY = "1";
}
