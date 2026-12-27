import { prisma } from '../db/prisma.js';
import { sendPushToUsers } from './pushService.js';

// Notificación in-app más push con el mismo destino.
export const notifyUsers = async (userIds, notificationType, message, url) => {
  if (userIds.length === 0) return;
  await prisma.notificationLog.createMany({
    data: userIds.map((userId) => ({ userId, notificationType, whatsappMessage: message })),
  });
  await sendPushToUsers(userIds, { title: 'KsaRed', body: message, url });
};

export const notifyAdmins = async (notificationType, message, url) => {
  const admins = await prisma.user.findMany({ where: { role: 'ADMIN', status: 'ACTIVE' }, select: { id: true } });
  await notifyUsers(admins.map((admin) => admin.id), notificationType, message, url);
};

export const getMyNotifications = async (userId) => {
  return prisma.notificationLog.findMany({
    where: { userId },
    orderBy: { sentAt: 'desc' },
    take: 50,
  });
};

export const getUnreadCount = async (userId) => {
  return prisma.notificationLog.count({ where: { userId, readAt: null } });
};

export const markAllAsRead = async (userId) => {
  await prisma.notificationLog.updateMany({
    where: { userId, readAt: null },
    data: { readAt: new Date() },
  });
};
