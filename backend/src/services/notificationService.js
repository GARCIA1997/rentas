import { prisma } from '../db/prisma.js';
import { sendPushToUsers } from './pushService.js';

// Notificación in-app más push con el mismo destino. Cada canal tiene su interruptor en Ajustes: el de
// la app es notificationsEnabled; el push se apaga dando de baja el dispositivo.
export const notifyUsers = async (userIds, notificationType, message, url, title) => {
  if (userIds.length === 0) return;
  const readers = await prisma.user.findMany({
    where: { id: { in: userIds }, notificationsEnabled: true },
    select: { id: true },
  });
  await prisma.notificationLog.createMany({
    data: readers.map(({ id }) => ({
      userId: id,
      notificationType,
      whatsappMessage: title ? `${title}. ${message}` : message,
    })),
  });
  await sendPushToUsers(userIds, { title: title ?? 'KsaRed', body: message, url });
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
