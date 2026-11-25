const prisma = require("../database/client");

async function sendPendingNotifications(api, userId, chatId) {
  const notifications = await prisma.notification.findMany({
    where: {
      userId,
      sentAt: null,
    },
    orderBy: {
      createdAt: "asc",
    },
  });

  let sent = 0;

  for (const notification of notifications) {
    try {
      await api.sendMessage(
        chatId.toString(),
        notification.message.slice(0, 3900)
      );

      await prisma.notification.update({
        where: { id: notification.id },
        data: { sentAt: new Date() },
      });

      sent++;
    } catch (error) {
      console.error(
        `Ошибка отправки уведомления ${notification.id}:`,
        error.message
      );
    }
  }

  return sent;
}

module.exports = {
  sendPendingNotifications,
};
