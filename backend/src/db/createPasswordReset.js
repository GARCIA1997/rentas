// Enlace para recuperar la contraseña de un administrador. Desde la app sólo se generan para
// inquilinos; éste es el camino cuando el propio administrador se quedó fuera.
//
//   docker compose -f docker-compose.prod.yml --env-file .env exec backend \
//     npm run password-reset -- 3121234567
import { prisma } from './prisma.js';
import { createPasswordReset } from '../services/passwordService.js';

const [phone] = process.argv.slice(2);

try {
  const user = phone && (await prisma.user.findUnique({ where: { phone } }));
  if (!user) {
    throw new Error('Indica el teléfono de una cuenta existente.');
  }
  const { token, expiresAt } = await createPasswordReset(user.id);
  console.log(`${process.env.FRONTEND_URL || 'http://localhost:3000'}/reset-password?token=${token}`);
  console.log(`Sirve una sola vez, hasta ${expiresAt.toISOString()}.`);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
