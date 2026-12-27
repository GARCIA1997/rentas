// Actualiza sólo las plantillas de contrato: npm run db:templates. El despliegue lo corre tras
// migrar. A diferencia de db:seed, no toca propiedades ni cuentas.
import { prisma } from './prisma.js';
import { syncTemplates } from './syncTemplates.js';

try {
  const admin = await prisma.user.findFirst({ where: { role: 'ADMIN' }, orderBy: { createdAt: 'asc' } });
  if (admin) {
    const names = await syncTemplates(prisma, admin.id);
    console.log(`Plantillas actualizadas: ${names.join(', ')}`);
  } else {
    // Base recién creada: las plantillas llegan con el primer db:seed.
    console.log('Sin administrador todavía; las plantillas se crean con db:seed.');
  }
} finally {
  await prisma.$disconnect();
}
